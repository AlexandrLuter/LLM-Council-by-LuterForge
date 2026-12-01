"""FastAPI backend for LLM Council."""

import asyncio
import base64
import binascii
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import BackgroundTasks, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator, model_validator
from dotenv import set_key

from . import providers, storage
from .config import CHAIRMAN_MODEL, COUNCIL_MODELS
from .council import (
    build_chairman_prompt,
    calculate_aggregate_rankings,
    generate_conversation_title,
    run_full_council,
    stage1_collect_responses,
    stage2_collect_rankings,
    stage3_synthesize_final,
)
from .providers import list_available_models, normalize_model_id


@asynccontextmanager
async def lifespan(_app: FastAPI):
    storage.prune_empty_conversations()
    storage.mark_interrupted_runs()
    yield


app = FastAPI(title="LLM Council | LuterForge API", lifespan=lifespan)
ENV_PATH = Path(__file__).resolve().parents[1] / ".env"
ACTIVE_MODEL_TASKS: Dict[str, Dict[str, asyncio.Task]] = {}
ACTIVE_EXCLUSIONS: Dict[str, set[str]] = {}
ACTIVE_RUN_TASKS: Dict[str, asyncio.Task] = {}


class CouncilStopped(Exception):
    """The user stopped this run before it advanced to another stage."""

ALLOWED_ATTACHMENT_TYPES = {
    "application/pdf",
    "image/gif",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/json",
    "application/xml",
    "text/csv",
    "text/markdown",
    "text/plain",
    "text/xml",
}
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024
MESSAGE_CHARACTER_LIMIT = 240_000

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CouncilSettings(BaseModel):
    """Models and per-model web research access for one conversation."""

    council_models: List[str] = Field(min_length=1)
    chairman_model: str
    web_search_models: List[str] = Field(default_factory=list)
    chairman_web_search: bool = False
    timeout_seconds: int = Field(default=240, ge=30, le=900)
    max_attempts: int = Field(default=3, ge=1, le=99)
    continue_with_chairman: bool = False

    @field_validator("council_models")
    @classmethod
    def unique_models(cls, value: List[str]) -> List[str]:
        normalized = [normalize_model_id(item) for item in value]
        if not normalized:
            raise ValueError("At least one council model is required")
        return normalized

    @field_validator("chairman_model")
    @classmethod
    def normalize_chairman(cls, value: str) -> str:
        return normalize_model_id(value)

    @field_validator("web_search_models")
    @classmethod
    def normalize_web_models(cls, value: List[str]) -> List[str]:
        return list(dict.fromkeys(normalize_model_id(item) for item in value))


def default_settings() -> CouncilSettings:
    return CouncilSettings(
        council_models=COUNCIL_MODELS,
        chairman_model=CHAIRMAN_MODEL,
    )


class CreateConversationRequest(BaseModel):
    settings: Optional[CouncilSettings] = None


class AttachmentInput(BaseModel):
    """Validated inline attachment supplied with the first user message."""

    filename: str = Field(min_length=1, max_length=255)
    mime_type: str
    size_bytes: int = Field(gt=0, le=MAX_ATTACHMENT_BYTES)
    data: str = Field(min_length=1)

    @field_validator("filename")
    @classmethod
    def safe_filename(cls, value: str) -> str:
        filename = Path(value).name.strip()
        if not filename or filename in {".", ".."}:
            raise ValueError("Invalid attachment filename")
        return filename

    @field_validator("mime_type")
    @classmethod
    def supported_mime_type(cls, value: str) -> str:
        mime_type = value.lower().split(";", 1)[0].strip()
        if mime_type not in ALLOWED_ATTACHMENT_TYPES:
            raise ValueError(f"Unsupported attachment type: {mime_type}")
        return mime_type

    @model_validator(mode="after")
    def valid_base64_and_size(self):
        try:
            decoded = base64.b64decode(self.data, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("Attachment data is not valid base64") from exc
        if len(decoded) != self.size_bytes:
            raise ValueError("Attachment size does not match its data")
        return self

    def provider_payload(self) -> Dict[str, Any]:
        return self.model_dump()

    def metadata(self) -> Dict[str, Any]:
        return self.model_dump(exclude={"data"})


class SendMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=MESSAGE_CHARACTER_LIMIT)
    settings: Optional[CouncilSettings] = None
    attachments: List[AttachmentInput] = Field(default_factory=list, max_length=5)

    @field_validator("content")
    @classmethod
    def content_not_blank(cls, value: str) -> str:
        content = value.strip()
        if not content:
            raise ValueError("Message cannot be empty")
        return content

    @model_validator(mode="after")
    def attachment_total_within_limit(self):
        if sum(item.size_bytes for item in self.attachments) > MAX_TOTAL_ATTACHMENT_BYTES:
            raise ValueError("Attachments exceed the 25 MB total limit")
        return self


class RenameConversationRequest(BaseModel):
    title: str = Field(min_length=1, max_length=100)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        title = value.strip()
        if not title:
            raise ValueError("Title cannot be empty")
        return title


class DraftRequest(BaseModel):
    draft: str = Field(default="", max_length=MESSAGE_CHARACTER_LIMIT)


class ExcludeModelRequest(BaseModel):
    run_id: str
    stage: int = Field(ge=1, le=3)
    model: str


class StopRunRequest(BaseModel):
    run_id: str


class ChairmanMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=MESSAGE_CHARACTER_LIMIT)

    @field_validator("content")
    @classmethod
    def content_not_blank(cls, value: str) -> str:
        content = value.strip()
        if not content:
            raise ValueError("Message cannot be empty")
        return content


class ChairmanContinuationRequest(BaseModel):
    enabled: bool


class ConversationMetadata(BaseModel):
    id: str
    created_at: str
    title: str
    message_count: int
    has_draft: bool = False
    run: Optional[Dict[str, Any]] = None
    followup: Optional[Dict[str, Any]] = None


class Conversation(BaseModel):
    id: str
    created_at: str
    title: str
    settings: Optional[Dict[str, Any]] = None
    draft: str = ""
    run: Optional[Dict[str, Any]] = None
    followup: Optional[Dict[str, Any]] = None
    messages: List[Dict[str, Any]]


class StartMessageResponse(BaseModel):
    run_id: str
    conversation: Conversation


class ChairmanMessageResponse(BaseModel):
    conversation: Conversation


def resolve_settings(
    conversation: Dict[str, Any], requested: Optional[CouncilSettings]
) -> CouncilSettings:
    if requested:
        return requested
    if conversation.get("settings"):
        return CouncilSettings.model_validate(conversation["settings"])
    return default_settings()


def _stage_start(conversation_id: str, run_id: str, stage_number: int) -> None:
    stage_key = f"stage{stage_number}"

    def update(run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
        if run["status"] != "running":
            raise CouncilStopped()
        run["current_stage"] = stage_number
        progress = assistant["progress"][stage_key]
        progress.update({
            "status": "running",
            "started_at": storage.utc_now(),
            "completed_at": None,
            "duration_seconds": None,
        })

    storage.update_run(conversation_id, run_id, update)


def _stage_model_progress(
    conversation_id: str,
    run_id: str,
    stage_key: str,
    progress_update: Dict[str, Any],
) -> None:
    def update(run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
        if run["status"] != "running":
            return
        model = progress_update["model"]
        assistant["progress"][stage_key]["models"].setdefault(model, {})
        if assistant["progress"][stage_key]["models"][model].get("status") == "excluded":
            return
        assistant["progress"][stage_key]["models"][model].update({
            key: value for key, value in progress_update.items() if key != "model"
        })

    storage.update_run(conversation_id, run_id, update)


def _stage_complete(
    conversation_id: str,
    run_id: str,
    stage_key: str,
    result: Any,
    duration_seconds: float,
    metadata: Optional[Dict[str, Any]] = None,
) -> Any:
    def update(run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
        assistant[stage_key] = (
            [item for item in result if item["model"] not in run.get("excluded_models", [])]
            if stage_key in {"stage1", "stage2"} else result
        )
        if stage_key == "stage3" and result and result["model"] in run.get("excluded_models", []):
            assistant[stage_key] = {
                "model": result["model"], "response": "Chairman excluded by user.",
                "excluded": True, "error": True,
            }
        if metadata is not None:
            assistant["metadata"] = metadata
        assistant["progress"][stage_key].update({
            "status": "complete",
            "completed_at": storage.utc_now(),
            "duration_seconds": duration_seconds,
        })

    conversation = storage.update_run(conversation_id, run_id, update)
    return conversation["messages"][-1][stage_key]


async def execute_council_run(
    conversation_id: str,
    run_id: str,
    request: SendMessageRequest,
    settings: CouncilSettings,
    attachment_payloads: List[Dict[str, Any]],
    is_first_message: bool,
) -> None:
    stage_durations: Dict[str, float] = {}
    model_tasks: Dict[str, asyncio.Task] = {}
    excluded_models: set[str] = set()
    ACTIVE_MODEL_TASKS[run_id] = model_tasks
    ACTIVE_EXCLUSIONS[run_id] = excluded_models
    ACTIVE_RUN_TASKS[run_id] = asyncio.current_task()
    title_task = (
        asyncio.create_task(generate_conversation_title(request.content))
        if is_first_message
        else None
    )
    try:
        _stage_start(conversation_id, run_id, 1)
        started = time.monotonic()

        async def report_stage1(progress: Dict[str, Any]) -> None:
            _stage_model_progress(conversation_id, run_id, "stage1", progress)

        stage1_results = await stage1_collect_responses(
            request.content,
            settings.council_models,
            set(settings.web_search_models),
            report_stage1,
            attachment_payloads,
            settings.timeout_seconds,
            model_tasks,
            excluded_models,
            settings.max_attempts,
        )
        stage_durations["stage1_seconds"] = round(time.monotonic() - started, 1)
        stage1_results = _stage_complete(
            conversation_id,
            run_id,
            "stage1",
            stage1_results,
            stage_durations["stage1_seconds"],
        )

        model_tasks.clear()
        _stage_start(conversation_id, run_id, 2)
        started = time.monotonic()
        if stage1_results:

            async def report_stage2(progress: Dict[str, Any]) -> None:
                _stage_model_progress(conversation_id, run_id, "stage2", progress)

            stage2_results, label_to_model = await stage2_collect_rankings(
                request.content,
                stage1_results,
                settings.council_models,
                set(settings.web_search_models),
                report_stage2,
                attachment_payloads,
                settings.timeout_seconds,
                model_tasks,
                excluded_models,
                settings.max_attempts,
            )
        else:
            stage2_results, label_to_model = [], {}
        stage_durations["stage2_seconds"] = round(time.monotonic() - started, 1)
        stage2_results = [
            item for item in stage2_results if item["model"] not in excluded_models
        ]
        metadata = {
            "label_to_model": label_to_model,
            "aggregate_rankings": calculate_aggregate_rankings(
                stage2_results, label_to_model
            ),
        }
        stage2_results = _stage_complete(
            conversation_id,
            run_id,
            "stage2",
            stage2_results,
            stage_durations["stage2_seconds"],
            metadata,
        )

        model_tasks.clear()
        _stage_start(conversation_id, run_id, 3)
        started = time.monotonic()
        stage3_attempt = 0

        async def report_stage3(progress: Dict[str, Any]) -> None:
            nonlocal stage3_attempt
            stage3_attempt = progress["attempt"]
            _stage_model_progress(conversation_id, run_id, "stage3", progress)

        if settings.chairman_model in excluded_models:
            stage3_result = {"model": settings.chairman_model, "response": "Chairman excluded by user.", "excluded": True, "error": True}
        elif not any(item["model"] not in excluded_models for item in stage1_results):
            stage3_result = {"model": settings.chairman_model, "response": "No council responses available.", "error": True}
        else:
            stage3_task = asyncio.create_task(stage3_synthesize_final(
                request.content,
                [item for item in stage1_results if item["model"] not in excluded_models],
                stage2_results,
                settings.chairman_model,
                settings.chairman_web_search,
                attachment_payloads,
                settings.timeout_seconds,
                report_stage3,
                settings.max_attempts,
            ))
            model_tasks[settings.chairman_model] = stage3_task
            try:
                stage3_result = await stage3_task
            except asyncio.CancelledError:
                if settings.chairman_model not in excluded_models:
                    raise
                stage3_result = {"model": settings.chairman_model, "response": "Chairman excluded by user.", "excluded": True, "error": True}
        stage_durations["stage3_seconds"] = round(time.monotonic() - started, 1)
        _stage_model_progress(
            conversation_id,
            run_id,
            "stage3",
            {
                "model": settings.chairman_model,
                "status": "excluded" if stage3_result.get("excluded") else "error" if stage3_result.get("error") else "complete",
                "duration_seconds": stage_durations["stage3_seconds"],
                "web_search": settings.chairman_web_search,
                "usage": stage3_result.get("usage"),
                "attempt": stage3_attempt + 1 if not stage3_result.get("error") else max(1, stage3_attempt),
                "max_attempts": settings.max_attempts,
                **({"error": None} if not stage3_result.get("error") else {}),
            },
        )
        _stage_complete(
            conversation_id,
            run_id,
            "stage3",
            stage3_result,
            stage_durations["stage3_seconds"],
        )

        total_duration = round(sum(stage_durations.values()), 1)

        def complete(run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
            run.update({
                "status": "completed",
                "current_stage": 3,
                "completed_at": storage.utc_now(),
                "total_duration_seconds": total_duration,
                "unread": True,
            })
            if stage3_result.get("error"):
                run["error"] = "No final answer was generated."
            assistant["timings"] = {
                **stage_durations,
                "total_seconds": total_duration,
            }

        storage.update_run(conversation_id, run_id, complete)
        if title_task:
            title = await title_task
            if title:
                storage.update_conversation_title(conversation_id, title)
    except (CouncilStopped, asyncio.CancelledError):
        if title_task and not title_task.done():
            title_task.cancel()
        return
    except Exception as exc:
        if title_task and not title_task.done():
            title_task.cancel()
        total_duration = round(sum(stage_durations.values()), 1)

        def fail(run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
            run.update({
                "status": "error",
                "completed_at": storage.utc_now(),
                "total_duration_seconds": total_duration,
                "unread": True,
                "error": str(exc),
            })
            assistant["error"] = str(exc)
            assistant["timings"] = {
                **stage_durations,
                "total_seconds": total_duration,
            }
            stage_key = f"stage{run.get('current_stage', 1)}"
            if assistant["progress"][stage_key]["status"] == "running":
                assistant["progress"][stage_key]["status"] = "error"
                assistant["progress"][stage_key]["completed_at"] = storage.utc_now()

        storage.update_run(conversation_id, run_id, fail)
    finally:
        ACTIVE_MODEL_TASKS.pop(run_id, None)
        ACTIVE_EXCLUSIONS.pop(run_id, None)
        ACTIVE_RUN_TASKS.pop(run_id, None)


@app.get("/")
async def root():
    return {"status": "ok", "service": "LLM Council | LuterForge API"}


class ApiKeysRequest(BaseModel):
    openrouter_api_key: Optional[str] = Field(default=None, max_length=4096)
    gemini_api_key: Optional[str] = Field(default=None, max_length=4096)

    @field_validator("openrouter_api_key", "gemini_api_key")
    @classmethod
    def validate_key(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = value.strip()
        if not value or any(character in value for character in "\r\n\x00"):
            raise ValueError("Enter a non-empty API key without line breaks")
        return value


@app.put("/api/keys")
def update_api_keys(keys: ApiKeysRequest, request: Request):
    """Persist changed keys and activate them for subsequent provider requests."""
    if request.client.host not in {"127.0.0.1", "::1", "testclient"}:
        raise HTTPException(status_code=403, detail="Local access only")
    origin = request.headers.get("origin")
    if origin and origin not in {"http://127.0.0.1:5173", "http://127.0.0.1:3000"}:
        raise HTTPException(status_code=403, detail="Origin not allowed")
    changes = {
        "OPENROUTER_API_KEY": keys.openrouter_api_key,
        "GEMINI_API_KEY": keys.gemini_api_key,
    }
    if all(value is None for value in changes.values()):
        raise HTTPException(status_code=422, detail="Enter at least one API key")
    try:
        for name, value in changes.items():
            if value is not None:
                set_key(str(ENV_PATH), name, value)
                os.environ[name] = value
                setattr(providers, name, value)
    except OSError:
        raise HTTPException(status_code=500, detail="Could not save API keys") from None
    return {"openrouter": bool(providers.OPENROUTER_API_KEY), "gemini": bool(providers.GEMINI_API_KEY)}


@app.get("/api/models")
async def get_models():
    catalog = await list_available_models()
    catalog["defaults"] = default_settings().model_dump()
    catalog["limits"] = {"message_characters": MESSAGE_CHARACTER_LIMIT}
    return catalog


@app.get("/api/conversations", response_model=List[ConversationMetadata])
async def list_conversations():
    return storage.list_conversations()


@app.post("/api/conversations", response_model=Conversation)
async def create_conversation(request: CreateConversationRequest):
    conversation = storage.create_conversation(str(uuid.uuid4()))
    if request.settings:
        storage.update_conversation_settings(
            conversation["id"], request.settings.model_dump()
        )
        conversation["settings"] = request.settings.model_dump()
    return conversation


@app.get("/api/conversations/search")
async def search_conversations(q: str = Query(min_length=1, max_length=200)):
    return storage.search_conversations(q)


@app.get("/api/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str):
    try:
        conversation = storage.get_conversation(conversation_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


@app.patch("/api/conversations/{conversation_id}", response_model=Conversation)
async def rename_conversation(
    conversation_id: str, request: RenameConversationRequest
):
    if storage.get_conversation(conversation_id) is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    storage.update_conversation_title(conversation_id, request.title)
    return storage.get_conversation(conversation_id)


@app.put("/api/conversations/{conversation_id}/draft", response_model=Conversation)
async def update_draft(conversation_id: str, request: DraftRequest):
    if storage.get_conversation(conversation_id) is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return storage.update_conversation_draft(conversation_id, request.draft)


@app.put("/api/conversations/{conversation_id}/chairman-continuation", response_model=Conversation)
async def update_chairman_continuation(
    conversation_id: str, request: ChairmanContinuationRequest
):
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    settings = resolve_settings(conversation, None).model_dump()
    settings["continue_with_chairman"] = request.enabled
    storage.update_conversation_settings(conversation_id, settings)
    return storage.get_conversation(conversation_id)


@app.post("/api/conversations/{conversation_id}/viewed", response_model=Conversation)
async def mark_conversation_viewed(conversation_id: str):
    if storage.get_conversation(conversation_id) is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return storage.mark_run_viewed(conversation_id)


@app.post("/api/conversations/{conversation_id}/exclude-model", response_model=Conversation)
async def exclude_model(conversation_id: str, request: ExcludeModelRequest):
    model = normalize_model_id(request.model)

    def exclude(run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
        if (run["status"] != "running" or run["current_stage"] != request.stage
                or assistant["progress"][f"stage{request.stage}"]["status"] != "running"):
            raise ValueError("This council stage is no longer active")
        current = assistant["progress"][f"stage{request.stage}"]["models"]
        if model not in current:
            raise ValueError("Model is not part of this stage")
        if model not in run["excluded_models"]:
            run["excluded_models"].append(model)
        for stage in range(request.stage, 4):
            progress = assistant["progress"][f"stage{stage}"]["models"]
            if model in progress:
                progress[model].update({"status": "excluded", "error": None})

    try:
        conversation = storage.update_run(conversation_id, request.run_id, exclude)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    excluded = ACTIVE_EXCLUSIONS.get(request.run_id)
    if excluded is not None:
        excluded.add(model)
    task = ACTIVE_MODEL_TASKS.get(request.run_id, {}).get(model)
    if task and not task.done():
        task.cancel()
    return conversation


@app.post("/api/conversations/{conversation_id}/stop", response_model=Conversation)
async def stop_run(conversation_id: str, request: StopRunRequest):
    def stop(run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
        if run["status"] != "running":
            raise ValueError("Council run is not active")
        run.update({"status": "stopped", "completed_at": storage.utc_now(), "unread": True})
        assistant["error"] = "Stopped by user."
        for stage in assistant["progress"].values():
            if stage["status"] in {"waiting", "running"}:
                stage.update({"status": "stopped", "completed_at": storage.utc_now()})
            for model in stage["models"].values():
                if model["status"] in {"waiting", "retrying"}:
                    model["status"] = "stopped"

    try:
        conversation = storage.update_run(conversation_id, request.run_id, stop)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    for task in ACTIVE_MODEL_TASKS.get(request.run_id, {}).values():
        if not task.done():
            task.cancel()
    task = ACTIVE_RUN_TASKS.get(request.run_id)
    if task and not task.done():
        task.cancel()
    return conversation


@app.delete("/api/conversations/{conversation_id}/empty", status_code=204)
async def delete_empty_conversation(conversation_id: str):
    if not storage.delete_conversation_if_empty(conversation_id):
        raise HTTPException(status_code=409, detail="Conversation is not empty")


@app.delete("/api/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: str):
    if not storage.delete_conversation(conversation_id):
        raise HTTPException(status_code=404, detail="Conversation not found")


async def _start_message(
    conversation_id: str,
    request: SendMessageRequest,
    background_tasks: BackgroundTasks,
) -> Dict[str, Any]:
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if (conversation.get("run") or {}).get("status") == "running":
        raise HTTPException(status_code=409, detail="A council run is already active")
    if conversation["messages"]:
        raise HTTPException(status_code=409, detail="This conversation already has a council request")
    settings = resolve_settings(conversation, request.settings)
    is_first_message = len(conversation["messages"]) == 0
    if request.attachments and not is_first_message:
        raise HTTPException(
            status_code=400,
            detail="Attachments are only allowed on the first message",
        )
    attachment_payloads = [item.provider_payload() for item in request.attachments]
    attachment_metadata = [item.metadata() for item in request.attachments]
    storage.update_conversation_settings(conversation_id, settings.model_dump())
    storage.save_chairman_attachments(conversation_id, attachment_payloads)
    storage.add_user_message(conversation_id, request.content, attachment_metadata)
    run_id = str(uuid.uuid4())
    storage.start_run(
        conversation_id,
        run_id,
        settings.council_models,
        settings.chairman_model,
    )
    background_tasks.add_task(
        execute_council_run,
        conversation_id,
        run_id,
        request,
        settings,
        attachment_payloads,
        is_first_message,
    )
    return {
        "run_id": run_id,
        "conversation": storage.get_conversation(conversation_id),
    }


async def execute_chairman_followup(conversation_id: str, followup_id: str) -> None:
    try:
        conversation = storage.get_conversation(conversation_id)
        settings = CouncilSettings.model_validate(conversation["settings"])
        original = next(message for message in conversation["messages"] if message["role"] == "user")
        council = next(message for message in conversation["messages"] if message.get("run_id"))
        history = [
            {"role": "user", "content": build_chairman_prompt(
                original["content"], council["stage1"] or [], council["stage2"] or []
            ), "attachments": conversation.get("_chairman_attachments") or []},
            {"role": "assistant", "content": council["stage3"]["response"]},
        ]
        later = conversation["messages"][conversation["messages"].index(council) + 1:]
        for user_message, reply in zip(later[::2], later[1::2]):
            if (user_message.get("role") == "user" and reply.get("role") == "chairman"
                    and reply.get("status") == "complete"):
                history.extend([
                    {"role": "user", "content": user_message["content"]},
                    {"role": "assistant", "content": reply["content"]},
                ])
        history.append({"role": "user", "content": later[-2]["content"]})
        response = await providers.query_model(
            settings.chairman_model, history, timeout=settings.timeout_seconds,
            web_search=settings.chairman_web_search, max_attempts=settings.max_attempts,
        )
        storage.finish_chairman_followup(
            conversation_id, followup_id, response,
            None if response else "Chairman did not answer after the configured attempts.",
        )
    except Exception as exc:
        storage.finish_chairman_followup(
            conversation_id, followup_id, None, f"Chairman request failed: {type(exc).__name__}"
        )


@app.post("/api/conversations/{conversation_id}/chairman-message", status_code=202, response_model=ChairmanMessageResponse)
async def send_chairman_message(
    conversation_id: str, request: ChairmanMessageRequest, background_tasks: BackgroundTasks
):
    followup_id = str(uuid.uuid4())
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    settings = resolve_settings(conversation, None)
    try:
        updated = storage.start_chairman_followup(
            conversation_id, followup_id, request.content, settings.chairman_model
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    background_tasks.add_task(execute_chairman_followup, conversation_id, followup_id)
    return {"conversation": updated}


@app.post(
    "/api/conversations/{conversation_id}/message",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=StartMessageResponse,
)
async def send_message(
    conversation_id: str,
    request: SendMessageRequest,
    background_tasks: BackgroundTasks,
):
    return await _start_message(conversation_id, request, background_tasks)


@app.post(
    "/api/conversations/{conversation_id}/message/stream",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=StartMessageResponse,
)
async def send_message_stream(
    conversation_id: str,
    request: SendMessageRequest,
    background_tasks: BackgroundTasks,
):
    """Compatibility route; work is no longer coupled to an SSE connection."""
    return await _start_message(conversation_id, request, background_tasks)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8001)
