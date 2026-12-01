# Using LLM Council

**English** · [Русский](usage.ru.md)

## Models and reviews

**Council setup** lets you select members and the chairman from searchable OpenRouter and Gemini catalogs. You can use the same model in both roles. **Copies** creates independent parallel requests with separate responses, reviews, progress and usage. Excluding one copy leaves the others active. The default council is defined in [`backend/config.py`](../backend/config.py).

Enable web research for individual members or the chairman. OpenRouter’s catalog shows published input and output prices in USD per million tokens. Direct Gemini entries link to Google’s pricing page. The run summary shows reported token usage and available costs for the three stages. Direct Gemini supplies token counts, and unavailable costs are marked as incomplete. The separate chat title request sits outside the council totals.

## Runs and follow-ups

**Settings** can update a provider key for new requests without restarting the backend. Apply each changed key to save it in `.env`. The same screen controls interface language, tooltips, the completion chime, the deadline per provider attempt and the total attempt count. The defaults are 240 seconds per attempt and three attempts. Apply deadline and attempt changes before starting a run.

The progress cards show the state of each request. Use the **Exclude** control on a model card to cancel its active request locally and exclude it from the rest of the run. **Stop council** ends the run. When **Continue with chairman** is enabled, follow-up messages go to the same chairman with the saved synthesis and conversation history.

## Attachments and message size

The first message accepts up to five attachments. Choose them with the attachment button or drop them into the composer. Supported formats include PDF, TXT, Markdown, CSV, JSON, XML, PNG, JPEG, WebP and GIF. Each file can be up to 10 MB, with a 25 MB combined limit. The app includes the original material in the requests for all three stages. Image support depends on the selected model.

Messages and drafts have a 240,000-character limit. The composer warns when an estimate approaches a selected model’s context window. Actual context usage depends on the model, prompt and attachments.

## Where data goes

The backend sends council requests to the selected providers. When an OpenRouter key is set, the backend also sends the first question through OpenRouter to generate the chat title, including for Gemini-only councils. It sends the question as text without attachments. For PDFs sent through OpenRouter, the app requests its file parser with the Cloudflare AI engine. API keys are kept in the local `.env` file and key values stay on the backend after you save them. Chats are saved as JSON under `data/conversations/`. Saved files can contain the full text and original attachment contents so the chairman can replay the context later.

Use the sidebar to search saved titles and messages, rename chats or delete them. Deleting a chat removes its local JSON file.

## Troubleshooting

- **The browser cannot reach the app.** Keep both backend and frontend terminals open and check their startup messages. The default ports are 8001 and 5173. If either is occupied, stop the process using that port before retrying.
- **A model fails or its catalog is unavailable.** Check whether its provider key has been applied in Settings, then confirm the model is available to your provider account. To test the setup, select a model from an available catalog and start with a short text question.
