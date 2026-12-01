"""JSON-based storage for conversations and persisted council-run state."""

import json
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from .config import DATA_DIR
from .providers import participant_slots


_storage_lock = threading.RLock()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def ensure_data_dir() -> None:
    Path(DATA_DIR).mkdir(parents=True, exist_ok=True)


def get_conversation_path(conversation_id: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9-]+", conversation_id):
        raise ValueError("Invalid conversation identifier")
    return os.path.join(DATA_DIR, f"{conversation_id}.json")


def _with_defaults(conversation: Dict[str, Any]) -> Dict[str, Any]:
    conversation.setdefault("title", "")
    conversation.setdefault("settings", None)
    conversation.setdefault("draft", "")
    conversation.setdefault("run", None)
    conversation.setdefault("followup", None)
    conversation.setdefault("messages", [])
    return conversation


def create_conversation(conversation_id: str) -> Dict[str, Any]:
    conversation = {
        "id": conversation_id,
        "created_at": utc_now(),
        "title": "",
        "settings": None,
        "draft": "",
        "run": None,
        "followup": None,
        "_chairman_attachments": [],
        "messages": [],
    }
    save_conversation(conversation)
    return conversation


def get_conversation(conversation_id: str) -> Optional[Dict[str, Any]]:
    path = get_conversation_path(conversation_id)
    with _storage_lock:
        if not os.path.exists(path):
            return None
        with open(path, "r", encoding="utf-8") as file:
            return _with_defaults(json.load(file))


def save_conversation(conversation: Dict[str, Any]) -> None:
    ensure_data_dir()
    path = get_conversation_path(conversation["id"])
    temporary_path = f"{path}.tmp"
    with _storage_lock:
        with open(temporary_path, "w", encoding="utf-8") as file:
            json.dump(_with_defaults(conversation), file, indent=2, ensure_ascii=False)
        os.replace(temporary_path, path)


def _mutate_conversation(
    conversation_id: str,
    mutator: Callable[[Dict[str, Any]], None],
) -> Dict[str, Any]:
    with _storage_lock:
        conversation = get_conversation(conversation_id)
        if conversation is None:
            raise ValueError(f"Conversation {conversation_id} not found")
        mutator(conversation)
        save_conversation(conversation)
        return conversation


def _run_summary(run: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not run:
        return None
    return {
        "id": run.get("id"),
        "status": run.get("status"),
        "current_stage": run.get("current_stage"),
        "total_stages": 3,
        "unread": bool(run.get("unread")),
        "started_at": run.get("started_at"),
        "completed_at": run.get("completed_at"),
        "total_duration_seconds": run.get("total_duration_seconds"),
        "error": run.get("error"),
    }


def list_conversations() -> List[Dict[str, Any]]:
    ensure_data_dir()
    conversations = []
    with _storage_lock:
        for filename in os.listdir(DATA_DIR):
            if not filename.endswith(".json"):
                continue
            path = os.path.join(DATA_DIR, filename)
            with open(path, "r", encoding="utf-8") as file:
                data = _with_defaults(json.load(file))
            if not data["messages"] and not data.get("draft", "").strip():
                continue
            conversations.append({
                "id": data["id"],
                "created_at": data["created_at"],
                "title": data["title"],
                "message_count": len(data["messages"]),
                "has_draft": bool(data.get("draft", "").strip()),
                "run": _run_summary(data.get("run")),
                "followup": data.get("followup"),
            })
    conversations.sort(key=lambda item: item["created_at"], reverse=True)
    return conversations


def prune_empty_conversations() -> None:
    """Remove unsent chats left behind by a closed browser session."""
    ensure_data_dir()
    with _storage_lock:
        for filename in os.listdir(DATA_DIR):
            if filename.endswith(".json") and re.fullmatch(r"[A-Za-z0-9-]+\.json", filename):
                delete_conversation_if_empty(filename[:-5])


def _matches_word(query: str, candidate: str) -> bool:
    query, candidate = query.casefold().replace("ё", "е"), candidate.casefold().replace("ё", "е")
    if query == candidate:
        return True
    if min(len(query), len(candidate)) < 3:
        return False
    common = len(os.path.commonprefix((query, candidate)))
    return common >= max(3, min(len(query), len(candidate)) - 2)


def search_conversations(query: str) -> List[Dict[str, Any]]:
    """Search titles and message text, returning the context of the best match."""
    words = re.findall(r"\w+", query.casefold())
    if not words:
        return []
    results = []
    for metadata in list_conversations():
        conversation = get_conversation(metadata["id"])
        if conversation is None:
            continue
        fields = [(conversation["title"], 3)]
        for message in conversation["messages"]:
            if message.get("content"):
                fields.append((message["content"], 2 if message["role"] == "user" else 1))
            if (message.get("stage3") or {}).get("response"):
                fields.append((message["stage3"]["response"], 1))
            for item in message.get("stage1") or []:
                fields.append((item.get("response", ""), 1))
            for item in message.get("stage2") or []:
                fields.append((item.get("ranking", ""), 1))
        tokens = [
            (field, weight, match) for field, weight in fields
            for match in re.finditer(r"\w+", field)
        ]
        if not all(any(_matches_word(word, match.group()) for field, weight, match in tokens) for word in words):
            continue
        best = max(
            ((weight, field, match) for field, weight, match in tokens if any(_matches_word(word, match.group()) for word in words)),
            key=lambda item: item[0],
        )
        _weight, field, match = best
        clean = " ".join(field.split())
        position = clean.casefold().find(match.group().casefold())
        start = max(0, position - 65)
        end = min(len(clean), position + 95)
        preview = f"{'…' if start else ''}{clean[start:end]}{'…' if end < len(clean) else ''}"
        results.append({**metadata, "preview": preview, "score": _weight})
    results.sort(key=lambda item: (item["score"], item["created_at"]), reverse=True)
    return [{key: value for key, value in item.items() if key != "score"} for item in results[:50]]


def add_user_message(
    conversation_id: str,
    content: str,
    attachments: Optional[List[Dict[str, Any]]] = None,
) -> None:
    def mutate(conversation: Dict[str, Any]) -> None:
        message: Dict[str, Any] = {"role": "user", "content": content}
        if attachments:
            message["attachments"] = attachments
        conversation["messages"].append(message)
        conversation["draft"] = ""

    _mutate_conversation(conversation_id, mutate)


def add_assistant_message(
    conversation_id: str,
    stage1: List[Dict[str, Any]],
    stage2: List[Dict[str, Any]],
    stage3: Dict[str, Any],
) -> None:
    _mutate_conversation(
        conversation_id,
        lambda conversation: conversation["messages"].append({
            "role": "assistant",
            "stage1": stage1,
            "stage2": stage2,
            "stage3": stage3,
        }),
    )


def update_conversation_title(conversation_id: str, title: str) -> None:
    _mutate_conversation(
        conversation_id,
        lambda conversation: conversation.__setitem__("title", title),
    )


def update_conversation_settings(conversation_id: str, settings: Dict[str, Any]) -> None:
    _mutate_conversation(
        conversation_id,
        lambda conversation: conversation.__setitem__("settings", settings),
    )


def save_chairman_attachments(conversation_id: str, attachments: List[Dict[str, Any]]) -> None:
    _mutate_conversation(
        conversation_id,
        lambda conversation: conversation.__setitem__("_chairman_attachments", attachments),
    )


def update_conversation_draft(conversation_id: str, draft: str) -> Dict[str, Any]:
    return _mutate_conversation(
        conversation_id,
        lambda conversation: conversation.__setitem__("draft", draft),
    )


def start_run(
    conversation_id: str,
    run_id: str,
    models: List[str],
    chairman_model: str,
) -> Dict[str, Any]:
    def mutate(conversation: Dict[str, Any]) -> None:
        existing = conversation.get("run")
        if existing and existing.get("status") == "running":
            raise RuntimeError("A council run is already active for this conversation")
        run = {
            "id": run_id,
            "status": "running",
            "current_stage": 1,
            "total_stages": 3,
            "unread": False,
            "started_at": utc_now(),
            "completed_at": None,
            "total_duration_seconds": None,
            "error": None,
            "excluded_models": [],
        }
        progress = {
            "stage1": {
                "status": "waiting",
                "started_at": None,
                "completed_at": None,
                "duration_seconds": None,
                "models": {
                    model: {"status": "waiting", "duration_seconds": None}
                    for model, _provider_model in participant_slots(models)
                },
            },
            "stage2": {
                "status": "waiting",
                "started_at": None,
                "completed_at": None,
                "duration_seconds": None,
                "models": {
                    model: {"status": "waiting", "duration_seconds": None}
                    for model, _provider_model in participant_slots(models)
                },
            },
            "stage3": {
                "status": "waiting",
                "started_at": None,
                "completed_at": None,
                "duration_seconds": None,
                "models": {
                    chairman_model: {"status": "waiting", "duration_seconds": None}
                },
            },
        }
        conversation["run"] = run
        conversation["messages"].append({
            "role": "assistant",
            "run_id": run_id,
            "stage1": None,
            "stage2": None,
            "stage3": None,
            "metadata": None,
            "progress": progress,
            "timings": None,
            "error": None,
        })

    return _mutate_conversation(conversation_id, mutate)


def update_run(
    conversation_id: str,
    run_id: str,
    updater: Callable[[Dict[str, Any], Dict[str, Any]], None],
) -> Dict[str, Any]:
    def mutate(conversation: Dict[str, Any]) -> None:
        run = conversation.get("run")
        if not run or run.get("id") != run_id:
            raise ValueError("Council run not found")
        assistant = next(
            (
                message
                for message in reversed(conversation["messages"])
                if message.get("role") == "assistant" and message.get("run_id") == run_id
            ),
            None,
        )
        if assistant is None:
            raise ValueError("Council run message not found")
        updater(run, assistant)

    return _mutate_conversation(conversation_id, mutate)


def start_chairman_followup(
    conversation_id: str, followup_id: str, content: str, chairman_model: str
) -> Dict[str, Any]:
    def mutate(conversation: Dict[str, Any]) -> None:
        if (conversation.get("run") or {}).get("status") != "completed":
            raise RuntimeError("The council has not completed")
        if not (conversation.get("settings") or {}).get("continue_with_chairman"):
            raise RuntimeError("Chairman continuation is disabled")
        if (conversation.get("followup") or {}).get("status") == "running":
            raise RuntimeError("A chairman response is already running")
        council = next((message for message in conversation["messages"] if message.get("run_id")), None)
        if not council or not council.get("stage3") or council["stage3"].get("error"):
            raise RuntimeError("The chairman did not complete the council response")
        conversation["messages"].extend([
            {"role": "user", "content": content},
            {"role": "chairman", "model": chairman_model, "content": None, "status": "running"},
        ])
        conversation["draft"] = ""
        conversation["followup"] = {
            "id": followup_id, "status": "running", "started_at": utc_now(),
            "completed_at": None, "error": None,
        }

    return _mutate_conversation(conversation_id, mutate)


def finish_chairman_followup(
    conversation_id: str, followup_id: str, response: Optional[Dict[str, Any]], error: Optional[str] = None
) -> Dict[str, Any]:
    def mutate(conversation: Dict[str, Any]) -> None:
        followup = conversation.get("followup") or {}
        if followup.get("id") != followup_id or followup.get("status") != "running":
            raise ValueError("Chairman response is no longer active")
        message = conversation["messages"][-1]
        message.update({
            "content": response.get("content") if response else None,
            "usage": response.get("usage") if response else None,
            "citations": response.get("citations", []) if response else [],
            "status": "complete" if response else "error",
            "error": error,
        })
        followup.update({
            "status": message["status"], "completed_at": utc_now(), "error": error,
        })

    return _mutate_conversation(conversation_id, mutate)


def mark_run_viewed(conversation_id: str) -> Dict[str, Any]:
    def mutate(conversation: Dict[str, Any]) -> None:
        if conversation.get("run"):
            conversation["run"]["unread"] = False

    return _mutate_conversation(conversation_id, mutate)


def delete_conversation_if_empty(conversation_id: str) -> bool:
    with _storage_lock:
        conversation = get_conversation(conversation_id)
        if conversation is None:
            return False
        if conversation["messages"] or conversation.get("draft", "").strip():
            return False
        run = conversation.get("run")
        if run and run.get("status") == "running":
            return False
        os.remove(get_conversation_path(conversation_id))
        return True


def mark_interrupted_runs() -> None:
    """Mark runs left active by a previous backend process as interrupted."""
    ensure_data_dir()
    for metadata in list_conversations():
        run = metadata.get("run")
        if run and run.get("status") == "running":
            def interrupt(current_run: Dict[str, Any], assistant: Dict[str, Any]) -> None:
                current_run.update({
                    "status": "error",
                    "completed_at": utc_now(),
                    "unread": True,
                    "error": "Backend restarted before the council run completed.",
                })
                stage_key = f"stage{current_run.get('current_stage', 1)}"
                progress = assistant.get("progress", {}).get(stage_key)
                if progress and progress.get("status") == "running":
                    progress["status"] = "error"
                    progress["completed_at"] = utc_now()
                assistant["error"] = current_run["error"]

            update_run(metadata["id"], run["id"], interrupt)
        if (metadata.get("followup") or {}).get("status") == "running":
            def interrupt_followup(conversation: Dict[str, Any]) -> None:
                conversation["followup"].update({
                    "status": "error", "completed_at": utc_now(),
                    "error": "Backend restarted before the chairman replied.",
                })
                conversation["messages"][-1].update({
                    "status": "error", "error": conversation["followup"]["error"],
                })

            _mutate_conversation(metadata["id"], interrupt_followup)


def delete_conversation(conversation_id: str) -> bool:
    path = get_conversation_path(conversation_id)
    with _storage_lock:
        if not os.path.exists(path):
            return False
        os.remove(path)
        return True
