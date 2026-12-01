"""Provider-neutral access to OpenRouter and the Google Gemini API."""

import asyncio
import base64
import logging
import ssl
import time
from collections import Counter, defaultdict
from typing import Any, Awaitable, Callable, Dict, List, Optional
from urllib.parse import quote

import httpx

from .config import (
    GEMINI_API_KEY,
    GEMINI_API_URL,
    OPENROUTER_API_KEY,
    OPENROUTER_API_URL,
    OPENROUTER_MODELS_URL,
)

logger = logging.getLogger(__name__)

ProgressCallback = Callable[[Dict[str, Any]], Awaitable[None]]


class EmptyResponseError(ValueError):
    """The provider completed a request without a usable answer."""


class ProviderResponseError(ValueError):
    """The provider returned an error payload without an HTTP error status."""


def _safe_error(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return f"HTTP {exc.response.status_code}"
    return type(exc).__name__


def _http_client(timeout: float) -> httpx.AsyncClient:
    """Create a client that trusts the operating system certificate store."""
    return httpx.AsyncClient(timeout=timeout, verify=ssl.create_default_context())


def normalize_model_id(model: str) -> str:
    """Return a provider-qualified model ID, keeping legacy IDs compatible."""
    return model if ":" in model.split("/", 1)[0] else f"openrouter:{model}"


def participant_slots(models: List[str]) -> List[tuple[str, str]]:
    """Give repeated model selections separate identities without changing provider IDs."""
    normalized = [normalize_model_id(model) for model in models]
    totals = Counter(normalized)
    seen: Dict[str, int] = defaultdict(int)
    slots = []
    for model in normalized:
        seen[model] += 1
        slot = f"{model}#{seen[model]}" if totals[model] > 1 else model
        slots.append((slot, model))
    return slots


def split_model_id(model: str) -> tuple[str, str]:
    normalized = normalize_model_id(model)
    provider, model_id = normalized.split(":", 1)
    if provider not in {"openrouter", "gemini"} or not model_id:
        raise ValueError(f"Unsupported model identifier: {model}")
    return provider, model_id.removeprefix("models/")


async def list_available_models() -> Dict[str, Any]:
    """Fetch model catalogs from all configured providers concurrently."""
    results = await asyncio.gather(
        _list_openrouter_models(), _list_gemini_models(), _check_openrouter_key(),
        return_exceptions=True,
    )
    models: List[Dict[str, Any]] = []
    providers = []
    for provider, result, configured in (
        ("openrouter", results[0], bool(OPENROUTER_API_KEY)),
        ("gemini", results[1], bool(GEMINI_API_KEY)),
    ):
        active = bool(configured and result and not isinstance(result, Exception))
        if provider == "openrouter":
            active = active and results[2] is True
        if isinstance(result, Exception):
            logger.warning("Unable to load %s model catalog: %s", provider, _safe_error(result))
            providers.append({"id": provider, "configured": configured, "available": False, "active": False})
        else:
            models.extend(result)
            providers.append({"id": provider, "configured": configured, "available": True, "active": active})
    models.sort(key=lambda item: (item["provider"], item["name"].lower()))
    return {"models": models, "providers": providers}


async def _check_openrouter_key() -> bool:
    if not OPENROUTER_API_KEY:
        return False
    try:
        async with _http_client(timeout=15.0) as client:
            response = await client.get(
                "https://openrouter.ai/api/v1/models/user",
                params={"limit": 1},
                headers={"Authorization": f"Bearer {OPENROUTER_API_KEY}"},
            )
            response.raise_for_status()
        return True
    except Exception as exc:
        logger.warning("OpenRouter key validation failed: %s", _safe_error(exc))
        return False


async def _list_openrouter_models() -> List[Dict[str, Any]]:
    key = OPENROUTER_API_KEY
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    async with _http_client(timeout=30.0) as client:
        response = await client.get(OPENROUTER_MODELS_URL, headers=headers)
        response.raise_for_status()
    return [
        {
            "id": f"openrouter:{item['id']}",
            "provider": "openrouter",
            "model_id": item["id"],
            "name": item.get("name") or item["id"],
            "description": item.get("description", ""),
            "created": item.get("created"),
            "context_length": item.get("context_length"),
            "pricing": {
                "prompt": (item.get("pricing") or {}).get("prompt"),
                "completion": (item.get("pricing") or {}).get("completion"),
            },
        }
        for item in response.json().get("data", [])
        if item.get("id")
    ]


async def _list_gemini_models() -> List[Dict[str, Any]]:
    key = GEMINI_API_KEY
    if not key:
        return []
    models: List[Dict[str, Any]] = []
    page_token = None
    async with _http_client(timeout=30.0) as client:
        while True:
            params = {"key": key, "pageSize": 1000}
            if page_token:
                params["pageToken"] = page_token
            response = await client.get(f"{GEMINI_API_URL}/models", params=params)
            response.raise_for_status()
            data = response.json()
            for item in data.get("models", []):
                methods = item.get("supportedGenerationMethods", [])
                if "generateContent" not in methods:
                    continue
                model_id = item.get("baseModelId") or item.get("name", "").removeprefix("models/")
                if model_id:
                    models.append({
                        "id": f"gemini:{model_id}",
                        "provider": "gemini",
                        "model_id": model_id,
                        "name": item.get("displayName") or model_id,
                        "description": item.get("description", ""),
                        "context_length": item.get("inputTokenLimit"),
                    })
            page_token = data.get("nextPageToken")
            if not page_token:
                return models


async def query_model(
    model: str,
    messages: List[Dict[str, Any]],
    timeout: float = 240.0,
    web_search: bool = False,
    max_attempts: int = 3,
    attempt_callback: Optional[ProgressCallback] = None,
) -> Optional[Dict[str, Any]]:
    """Query a model with a total deadline per attempt and bounded retries."""
    normalized = normalize_model_id(model)
    for attempt in range(1, max_attempts + 1):
        try:
            provider, model_id = split_model_id(normalized)
            query = _query_openrouter if provider == "openrouter" else _query_gemini
            result = await asyncio.wait_for(
                query(model_id, messages, timeout, web_search), timeout=timeout
            )
            if not (result.get("content") or "").strip():
                raise EmptyResponseError()
            return result
        except Exception as exc:
            reason = _safe_error(exc)
            retryable = not (
                isinstance(exc, httpx.HTTPStatusError)
                and exc.response.status_code < 500
                and exc.response.status_code != 429
            ) and not isinstance(exc, RuntimeError)
            retrying = attempt < max_attempts and retryable
            logger.warning(
                "Model %s attempt %d/%d failed: %s",
                normalized, attempt, max_attempts, reason,
            )
            if attempt_callback:
                await attempt_callback({
                    "model": normalized,
                    "status": "retrying" if retrying else "error",
                    "attempt": attempt,
                    "next_attempt": attempt + 1 if retrying else None,
                    "max_attempts": max_attempts,
                    "error": reason,
                })
            if not retrying:
                return None
    return None


async def _query_openrouter(
    model: str, messages: List[Dict[str, Any]], timeout: float, web_search: bool
) -> Dict[str, Any]:
    key = OPENROUTER_API_KEY
    if not key:
        raise RuntimeError("OPENROUTER_API_KEY is not configured")
    provider_messages, has_pdf = _openrouter_messages(messages)
    payload: Dict[str, Any] = {"model": model, "messages": provider_messages}
    if has_pdf:
        payload["plugins"] = [{
            "id": "file-parser",
            "pdf": {"engine": "cloudflare-ai"},
        }]
    if web_search:
        payload["tools"] = [{
            "type": "openrouter:web_search",
            "parameters": {"engine": "auto", "max_uses": 3, "max_total_results": 15},
        }]
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    async with _http_client(timeout=timeout) as client:
        response = await client.post(OPENROUTER_API_URL, headers=headers, json=payload)
        response.raise_for_status()
    data = response.json()
    if data.get("error"):
        raise ProviderResponseError()
    message = data["choices"][0]["message"]
    usage = data.get("usage") or {}
    citations = [
        annotation
        for annotation in message.get("annotations", [])
        if annotation.get("type") == "url_citation"
    ]
    return {
        "content": message.get("content", ""),
        "reasoning_details": message.get("reasoning_details"),
        "citations": citations,
        "usage": {"total_tokens": usage.get("total_tokens"), "cost_usd": usage.get("cost")},
    }


async def _query_gemini(
    model: str, messages: List[Dict[str, Any]], timeout: float, web_search: bool
) -> Dict[str, Any]:
    key = GEMINI_API_KEY
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not configured")
    contents = _gemini_contents(messages)
    payload: Dict[str, Any] = {"contents": contents}
    if web_search:
        payload["tools"] = [{"google_search": {}}]
    url = f"{GEMINI_API_URL}/models/{quote(model, safe='-_.')}:generateContent"
    async with _http_client(timeout=timeout) as client:
        response = await client.post(
            url,
            headers={"x-goog-api-key": key, "Content-Type": "application/json"},
            json=payload,
        )
        response.raise_for_status()
    data = response.json()
    if data.get("error"):
        raise ProviderResponseError()
    candidate = data.get("candidates", [{}])[0]
    parts = candidate.get("content", {}).get("parts", [])
    content = "".join(part.get("text", "") for part in parts if "text" in part)
    grounding = candidate.get("groundingMetadata", {})
    citations = [chunk.get("web", {}) for chunk in grounding.get("groundingChunks", []) if chunk.get("web")]
    usage = data.get("usageMetadata") or {}
    return {
        "content": content,
        "reasoning_details": None,
        "citations": citations,
        "usage": {"total_tokens": usage.get("totalTokenCount"), "cost_usd": None},
    }


async def query_models_parallel(
    models: List[str],
    messages: List[Dict[str, Any]],
    web_search_models: Optional[set[str]] = None,
    progress_callback: Optional[ProgressCallback] = None,
    timeout: float = 240.0,
    model_tasks: Optional[Dict[str, asyncio.Task]] = None,
    excluded_models: Optional[set[str]] = None,
    max_attempts: int = 3,
) -> Dict[str, Optional[Dict[str, Any]]]:
    """Query models concurrently and report each completion independently."""
    web_search_models = {normalize_model_id(item) for item in (web_search_models or set())}
    slots = [
        (slot, model) for slot, model in participant_slots(models)
        if slot not in (excluded_models or set())
    ]

    async def run(slot: str, model: str) -> Optional[Dict[str, Any]]:
        started = time.monotonic()
        failures = 0

        async def report_attempt(update: Dict[str, Any]) -> None:
            nonlocal failures
            failures = update["attempt"]
            if progress_callback:
                await progress_callback({**update, "model": slot})

        try:
            result = await query_model(
                model, messages, timeout=timeout,
                web_search=model in web_search_models,
                max_attempts=max_attempts,
                attempt_callback=report_attempt,
            )
        except asyncio.CancelledError:
            return None
        if progress_callback:
            await progress_callback({
                "model": slot,
                "status": "complete" if result is not None else "error",
                "duration_seconds": round(time.monotonic() - started, 1),
                "web_search": model in web_search_models,
                "usage": result.get("usage") if result else None,
                "attempt": failures + 1 if result is not None else max(1, failures),
                "max_attempts": max_attempts,
                **({"error": None} if result is not None else {}),
            })
        return result

    tasks = [asyncio.create_task(run(slot, model)) for slot, model in slots]
    if model_tasks is not None:
        model_tasks.update((slot, task) for (slot, _model), task in zip(slots, tasks))
    results = await asyncio.gather(*tasks, return_exceptions=True)
    return {
        slot: result if not isinstance(result, BaseException) else None
        for (slot, _model), result in zip(slots, results)
    }


def _attachment_data_url(attachment: Dict[str, Any]) -> str:
    return f"data:{attachment['mime_type']};base64,{attachment['data']}"


def _text_attachment_part(attachment: Dict[str, Any]) -> Dict[str, str]:
    decoded = base64.b64decode(attachment["data"]).decode("utf-8")
    return {
        "type": "text",
        "text": f"\n\n--- Attached file: {attachment['filename']} ---\n{decoded}",
    }


def _openrouter_messages(
    messages: List[Dict[str, Any]],
) -> tuple[List[Dict[str, Any]], bool]:
    """Convert internal attachments to OpenRouter multimodal content parts."""
    converted = []
    has_pdf = False
    for message in messages:
        attachments = message.get("attachments") or []
        if not attachments:
            converted.append({"role": message["role"], "content": message.get("content", "")})
            continue
        parts: List[Dict[str, Any]] = [{"type": "text", "text": message.get("content", "")}]
        for attachment in attachments:
            mime_type = attachment["mime_type"]
            if mime_type == "application/pdf":
                has_pdf = True
                parts.append({
                    "type": "file",
                    "file": {
                        "filename": attachment["filename"],
                        "file_data": _attachment_data_url(attachment),
                    },
                })
            elif mime_type.startswith("image/"):
                parts.append({
                    "type": "image_url",
                    "image_url": {"url": _attachment_data_url(attachment)},
                })
            else:
                parts.append(_text_attachment_part(attachment))
        converted.append({"role": message["role"], "content": parts})
    return converted, has_pdf


def _gemini_contents(messages: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Convert internal attachments to Gemini REST content parts."""
    contents = []
    for message in messages:
        role = "model" if message.get("role") == "assistant" else "user"
        parts: List[Dict[str, Any]] = [{"text": message.get("content", "")}]
        for attachment in message.get("attachments") or []:
            mime_type = attachment["mime_type"]
            if mime_type == "application/pdf" or mime_type.startswith("image/"):
                parts.append({
                    "inline_data": {
                        "mime_type": mime_type,
                        "data": attachment["data"],
                    }
                })
            else:
                text_part = _text_attachment_part(attachment)
                parts.append({"text": text_part["text"]})
        contents.append({"role": role, "parts": parts})
    return contents
