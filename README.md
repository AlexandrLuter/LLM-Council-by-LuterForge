**English** · [Русский](README.ru.md)

# LLM Council by LuterForge · Compare AI answers and see what changes the conclusion

When you want a second opinion and a reasoned assessment, ask LLM Council by LuterForge. The council collects independent answers from several models, asks the models to review the answers without author names, and passes all drafts and reviews to a chairman model. You can open the drafts and reviews to see which assumptions shaped the final answer.

To run the app, you need an OpenRouter or Google Gemini API key. Council requests go to the selected providers and may incur charges. With an OpenRouter key, the first question also goes to OpenRouter to name the chat.

Follow the [quick start](#quick-start) to run a council on your computer.

![A question branches into two drafts, which converge at peer review and lead to a final answer with a marked finding](assets/readme/council-hero.svg)

**Demo with scripted model responses.** A commuter is choosing between a $240 used bike and a $340 new one. One draft leaves $110 in the budget for repairs, but the review finds that $100 in repairs already makes the prices equal. If both bikes suit the route, the chairman recommends used for repairs under $100 and new otherwise.

![English recording showing a bike question, both drafts and the 100-dollar repair threshold, followed by council setup and chat search](assets/readme/bike-demo-en.gif)

Choose which models sit on the council, how many copies of each to run, and which models can search the web.

[Still image of the final answer](assets/readme/bike-demo-en.png)

![The peer review distinguishes the 110 dollars available for repairs from the 100-dollar repair cost that makes the bike prices equal](assets/readme/bike-flow-en.gif)

[Static workflow](assets/readme/bike-flow-en.svg)

<a name="quick-start"></a>

## 📥 Quick start

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and [Node.js](https://nodejs.org/en/download) 20.19+ on the 20.x line or 22.12+. The project pins Python 3.10 for uv. The steps were verified on Windows 11. Get a key from [OpenRouter](https://openrouter.ai/keys) or [Google AI Studio](https://aistudio.google.com/apikey). Both key pages require sign-in.

1. Install Git, then clone the repository. If you already have the source, open that folder in a terminal and start with `uv sync --locked`.

   ```sh
   git clone https://github.com/AlexandrLuter/LLM-Council-by-LuterForge.git
   cd LLM-Council-by-LuterForge
   uv sync --locked
   npm --prefix frontend ci
   ```

2. Copy [`.env.example`](.env.example) to `.env` in the same folder and set `OPENROUTER_API_KEY` or `GEMINI_API_KEY`. To mix providers, set both.
3. **Start on Windows.** After completing steps 1 and 2, double-click [`Start LLM Council.cmd`](Start%20LLM%20Council.cmd) in File Explorer. It starts the backend and frontend and opens the app in your browser. Keep the launcher window open while you use the app.

   To start manually, run these commands from the project folder in two separate terminals and leave both open.

   ```sh
   uv run --locked python -m backend.main
   ```

   ```sh
   npm --prefix frontend run dev
   ```

4. If the browser didn’t open automatically, go to [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Select **New conversation**, open **Council setup**, choose two available members and a chairman, and try the [commuter bike question](#compare-two-commuter-bikes). Read the synthesis, then open **Inspect model responses and peer review**.

## ✨ Features

### Choose the models and what they receive

- **Build a council for each question.** In **Council setup**, pick members and a chairman from OpenRouter and direct Gemini. Search by model name or ID. A mixed council needs both keys.
- **Ask the same model twice.** Set **Copies** to **2** for one model to get two independent responses and reviews. Each is a separate provider request.
- **Set web access model by model.** Use **Web** for individual members and **Allow web research for chairman** for the synthesis. Where the provider supplies citations, the response can show source links.
- **See rates before sending.** The interface shows available input and output token rates directly from the OpenRouter catalog. The Gemini catalog links to the provider’s pricing. [Model settings and rates](docs/usage.md#models-and-reviews)
- **Include a source file.** Attach a PDF, a supported image or a UTF-8 text file to the first message. The composer tracks the character limit and warns about estimated model context. [Formats and limits](docs/usage.md#attachments-and-message-size)

### Inspect the result and manage runs

- **Read the answers behind the synthesis.** Switch between the independent responses and inspect peer evaluations and the aggregate ranking when available. Chat history preserves the intermediate work and the synthesis.
- **Read and reuse formatted output.** The chat renders lists, tables and code blocks as Markdown across all three stages. **Copy** takes the source text of a response, raw review or final answer.
- **Ask the chairman a follow-up.** Turn on **Continue with chairman after the council** in **Settings** to keep discussing the synthesis in that chat.
- **Control slow requests.** Watch individual attempts, exclude a participant or select **Stop council**. A run can keep working while you switch chats and start a council in another chat. Restarting the backend interrupts active runs.
- **Check reported usage.** The app shows tokens and available costs per stage and across the council. It flags missing cost data and excludes the separate title request. [Run controls and follow-ups](docs/usage.md#runs-and-follow-ups)
- **Return to earlier work.** Search locally saved chat titles and messages, rename chats, or delete them.
- **Choose the interface language.** In **Settings → Interface language**, select **EN** or **RU** to use the app in English or Russian.
- **Show or hide tooltips.** In **Settings**, use **Tips on** / **Tips off** to see what controls do or hide the hints when you no longer need them.
- **Hear when the council finishes.** In **Settings**, toggle **Play a sound when the council finishes** to get an audible cue or keep the app quiet.

## 📖 Use cases

### Compare two commuter bikes

Select two models in **Council setup**, choose a chairman and leave web research off. Send this question.

> I cycle 8 km to work and have a hard $350 budget. A used bike costs $240 before repairs. A new one is $340 ready to ride. Which should I choose, and what would change your answer? Answer in English.

Open **Inspect model responses and peer review** and switch between the two drafts. In the demo, one finds that a used bike leaves **$110** for repairs. The other favors a ready-to-ride bike for **$340**. The peer review points out that **$240 + $100 = $340**. If both bikes suit the same commute, the used bike is cheaper below **$100** in repairs. At **$100** it costs the same, and anything higher makes the new bike cheaper. Model answers vary. Check the calculation and ask for an actual repair estimate before deciding.

### Choose a webcam for video calls

Ask the council to compare options under 70 dollars for evening calls with a warm lamp to one side. Specify 1080p and a monitor clip. Ask it to weigh low-light clarity against mount stability. Use the shortlist to check sample footage in reviews, the mounting specs, and the current price before ordering.

### Change careers and build a roadmap

Try the work before spending months training for a role you might not enjoy.

> I work in support and can spend eight hours a week for six months. I'm choosing between data analytics and software testing. What does a typical day look like in each role? Give me one small trial task for each role and a six-month learning roadmap with checkpoints and specific steps for the first two weeks.

Compare the council’s arguments and decide which path to explore further.

## 🛠️ Configuration and help

<details>
<summary>Provider keys, run settings and data</summary>

Use **Settings** to update a provider key for future requests, change the timeout or set the attempt limit. For example, set **Model timeout (seconds)** to **60** and select **Apply**. Subsequent requests use a 60-second limit per attempt. [Settings and run controls](docs/usage.md#runs-and-follow-ups)

The web app is served by your computer. The backend sends prompts, attachments and relevant drafts, reviews or conversation context to selected providers. In peer review it replaces the model names with labels such as **Response A**. The contents of the answers and attachments are still sent. When an OpenRouter key is configured, the first question also goes to OpenRouter to generate the chat title, even when the council uses only direct Gemini. The title request contains only the text of the question. Chats, drafts, outputs and attachment contents are stored locally under `data/conversations/`. The backend keeps API keys in `.env`. [Data handling](docs/usage.md#where-data-goes)

If the app cannot reach the backend or a model does not respond, see [troubleshooting](docs/usage.md#troubleshooting).

</details>

[Accessibility](ACCESSIBILITY.md)

## Credits

Based on [LLM Council by Andrej Karpathy](https://github.com/karpathy/llm-council).

Alexandr Luter develops the LuterForge version.
