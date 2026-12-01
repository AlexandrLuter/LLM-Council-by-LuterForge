"""Backward-compatible imports for the provider-neutral client."""

from .providers import query_model, query_models_parallel

__all__ = ["query_model", "query_models_parallel"]
