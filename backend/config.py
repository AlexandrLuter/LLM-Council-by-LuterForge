"""Configuration for the LLM Council."""

import os
from dotenv import load_dotenv

load_dotenv()

# OpenRouter API key
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

# Council members - list of OpenRouter model identifiers
COUNCIL_MODELS = [
    "deepseek/deepseek-v4-flash-0731",
    "openai/gpt-5.6-luna-pro",
    "minimax/minimax-m3",
    "deepseek/deepseek-v4-pro",
    "deepseek/deepseek-v3.2",
    "openai/gpt-oss-120b",
    "google/gemini-3.1-flash-lite",
]

# Chairman model - synthesizes final response
CHAIRMAN_MODEL = "google/gemini-3.1-pro-preview"

# OpenRouter API endpoint
OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions"
OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models"
GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta"

# Data directory for conversation storage
DATA_DIR = "data/conversations"
