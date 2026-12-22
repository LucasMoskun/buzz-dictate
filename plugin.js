// Dictate: talk, and the words are typed into the message box as text.
//
// Two parts:
//   1. A speech provider ("OpenAI (Dictate)") that answers Buzz's WebRTC offer
//      with an OpenAI Realtime transcription session. Buzz owns the microphone.
//   2. A button in the message box toolbar that listens and inserts the
//      transcript at the caret, so the message is sent as ordinary text.
//
// Context: before each listen the button collects a word list (your own words
// from Settings, plus names and unusual terms from the conversation on screen)
// and the provider passes it to the model so names come out right.

export const inject = ["react", "conversation", "speech", "host"];

const SLOT = "openai";
const PROVIDER_ID = "openai";
const SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
const CALLS_URL = "https://api.openai.com/v1/realtime/calls";
const MODEL = "gpt-live-transcribe";
const SETTINGS_KEY = "cool.nilor.dictate.settings.v1";
const DEFAULT_WORDS = "Buzz";
const DELAYS = ["minimal", "low", "medium", "high", "xhigh"];
/** A forgotten microphone stops after this long. */
const MAX_LISTEN_MS = 5 * 60 * 1000;
const MAX_KEYWORDS = 60;
const MAX_AUTO_KEYWORDS = 30;

// ---------------------------------------------------------------- word list

/** One keyword per line for the model: no angle brackets or line breaks. */
function cleanKeyword(raw) {
  const word = String(raw ?? "")
    .replace(/[<>\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return word.length >= 2 && word.length <= 40 ? word : "";
}

/** Names and unusual terms in message text: words with a capital that do not
 * start a sentence, and words with inner capitals or digits (GitHub, R2D2). */
function unusualTerms(text, limit = MAX_AUTO_KEYWORDS) {
  const plain = String(text ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/\b(?:https?|wss?|buzz|nostr):\/\/\S+/g, " ")
    .replace(/\b[0-9a-f]{12,}\b/gi, " ")
    .replace(/\bnpub1[0-9a-z]+\b/g, " ");
  const counts = new Map();
  const token = /[A-Za-z][A-Za-z0-9'’-]{1,}/g;
  let match;
  while ((match = token.exec(plain))) {
    const word = match[0].replace(/['’-]+$/, "").replace(/['’]s$/, "");
    if (word.length < 3 || word.length > 30) continue;
    const rest = word.slice(1);
    const innerMark = /[A-Z0-9]/.test(rest);
    const capital = /^[A-Z]/.test(word);
    if (!innerMark && !capital) continue;
    if (!innerMark) {
      // A plain capitalized word counts only in the middle of a sentence.
      const before = plain.slice(0, match.index).replace(/[\s"'“”‘’(*_#>@-]+$/, "");
      const last = before.slice(-1);
      if (!before || /[.!?:\n|]/.test(last)) continue;
    }
    const key = word.toLowerCase();
    const seen = counts.get(key);
    if (seen) seen.count += 1;
    else counts.set(key, { word, count: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((each) => each.word);
}

/** The user's words first, then the conversation's, without repeats. */
function mergeKeywords(lists, limit = MAX_KEYWORDS) {
  const seen = new Set();
  const out = [];
  for (const list of lists)
    for (const raw of list) {
      const word = cleanKeyword(raw);
      const key = word.toLowerCase();
      if (!word || seen.has(key)) continue;
      seen.add(key);
      out.push(word);
      if (out.length >= limit) return out;
    }
  return out;
}

function splitWords(text) {
  return String(text ?? "")
    .split(/[,\n]/)
    .map((each) => each.trim())
    .filter(Boolean);
}

/** The body for OpenAI's client secret call. */
function sessionBody({ delay, hints }) {
  const transcription = { model: MODEL };
  if (DELAYS.includes(delay)) transcription.delay = delay;
  if (hints?.prompt) transcription.prompt = hints.prompt;
  if (hints?.keywords?.length) transcription.keywords = hints.keywords;
  return JSON.stringify({
    expires_after: { anchor: "created_at", seconds: 60 },
    session: {
      type: "transcription",
      audio: { input: { transcription, turn_detection: null } },
    },
  });
}

function failureFor(status) {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 429) return "rate_limited";
  if (status === 400 || status === 404 || status === 422) return "invalid_request";
  return "service_error";
}

/** Answers Buzz's offer through OpenAI. `request` is `ctx.host.request`. */
async function connectOpenAI({ request, offer, delay, hints, timeoutMs, signal }) {
  const budget = Math.max(3000, Math.min(Number(timeoutMs) || 20000, 20000) - 1000);
  const mint = (body) =>
    request({
      url: SECRETS_URL,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      secretSlot: SLOT,
      timeoutMs: budget,
    });
  let minted = await mint(sessionBody({ delay, hints }));
  // A keyword or prompt the model refuses rejects the whole session: try once
  // more with nothing but the model.
  if (minted.status === 400 && !signal?.aborted) minted = await mint(sessionBody({}));
  if (signal?.aborted) return { outcome: "failed", reason: "timeout" };
  if (minted.status < 200 || minted.status >= 300)
    return { outcome: "failed", reason: failureFor(minted.status) };
  let key;
  try {
    key = JSON.parse(minted.body)?.value;
  } catch {
    key = undefined;
  }
  if (typeof key !== "string" || !key) return { outcome: "failed", reason: "invalid_response" };
  const call = await request({
    url: CALLS_URL,
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/sdp" },
    body: offer,
    timeoutMs: budget,
  });
  if (call.status < 200 || call.status >= 300)
    return { outcome: "failed", reason: failureFor(call.status) };
  if (typeof call.body !== "string" || !call.body.trimStart().startsWith("v="))
    return { outcome: "failed", reason: "invalid_response" };
  return { outcome: "answered", sdp: call.body };
}

// --------------------------------------------------------------------- plugin

export function apply(ctx) {
  const React = ctx.react;
  const h = React.createElement;
  const { useState, useRef, useEffect, useCallback } = React;
  const ui = ctx.reflect.get("ui");
  const notices = ctx.reflect.get("notices");
  const providerKey = `${ctx.pluginOwner?.id ?? "cool.nilor.dictate"}/${PROVIDER_ID}`;

  // ---- settings kept on this device
  const readSettings = () => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "{}");
      return {
        words: typeof saved.words === "string" ? saved.words : DEFAULT_WORDS,
        useConversation: saved.useConversation !== false,
        delay: DELAYS.includes(saved.delay) ? saved.delay : "high",
      };
    } catch {
      return { words: DEFAULT_WORDS, useConversation: true, delay: "high" };
    }
  };
  let settings = readSettings();
  // First run: keep the starting word list on this device, so a later change
  // to the built-in default never replaces what the person has been using.
  try {
    if (window.localStorage.getItem(SETTINGS_KEY) === null)
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Unreadable storage: the defaults apply for this session.
  }
  const saveSettings = (patch) => {
    settings = { ...settings, ...patch };
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Still in effect for this session.
    }
  };

  // ---- whether an OpenAI key is saved (the plugin never sees the key)
  let secret = "checking";
  const listeners = new Set();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const refreshSecret = async () => {
    let next = "unconfirmed";
    try {
      const status = await ctx.host.secrets?.status(SLOT);
      if (status === "saved") next = "ready";
      else if (status === "missing" || status === "unreadable") next = "needs-setup";
    } catch {
      next = "unconfirmed";
    }
    if (next !== secret) {
      secret = next;
      notify();
    }
  };
  void refreshSecret();

  // ---- the word list for the next listen, set by the button just before it
  let pendingHints;

  // ---- speech provider
  function ProviderSettings() {
    const [, redraw] = useState(0);
    const [words, setWords] = useState(settings.words);
    const [useConversation, setUseConversation] = useState(settings.useConversation);
    const [note, setNote] = useState("");
    useEffect(() => {
      const listener = () => redraw((n) => n + 1);
      listeners.add(listener);
      void refreshSecret();
      return () => void listeners.delete(listener);
    }, []);
    const secrets = ctx.host.secrets;
    const saved = secret === "ready";
    const keyButton =
      typeof secrets?.entryButton === "function"
        ? secrets.entryButton(SLOT, {
            label: saved ? "Replace OpenAI key" : "Add OpenAI key",
            onResult(result) {
              if (result.outcome === "error") setNote(String(result.error?.message ?? "Couldn’t save the key."));
              else setNote(result.outcome === "saved" ? "Key saved." : "");
              void refreshSecret();
            },
          })
        : h(
            ui?.Button ?? "button",
            { type: "button", onClick: () => void secrets?.openSettings?.(SLOT).catch(() => {}) },
            "Open key settings",
          );
    const wordsInput = ui?.Input
      ? h(ui.Input, {
          value: words,
          maxLength: 1200,
          placeholder: "Names and terms, separated by commas",
          onValueChange: (value) => {
            setWords(value);
            saveSettings({ words: value });
          },
        })
      : h("input", {
          type: "text",
          value: words,
          style: { width: "100%" },
          onChange: (event) => {
            setWords(event.target.value);
            saveSettings({ words: event.target.value });
          },
        });
    const toggle = ui?.Switch
      ? h(ui.Switch, {
          label: "Also use names from the conversation I’m in",
          checked: useConversation,
          onCheckedChange: (checked) => {
            setUseConversation(checked);
            saveSettings({ useConversation: checked });
          },
        })
      : h(
          "label",
          null,
          h("input", {
            type: "checkbox",
            checked: useConversation,
            onChange: (event) => {
              setUseConversation(event.target.checked);
              saveSettings({ useConversation: event.target.checked });
            },
          }),
          " Also use names from the conversation I’m in",
        );
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "var(--space-2, 8px)" } },
      h(
        "p",
        null,
        saved
          ? "Your OpenAI key is saved on this Mac. Audio goes to OpenAI only while you dictate."
          : "Add an OpenAI API key to start. Buzz keeps it in its own key store; this plugin never sees it.",
      ),
      h("div", { style: { display: "flex", gap: "var(--space-2, 8px)", alignItems: "center", flexWrap: "wrap" } },
        keyButton,
        saved && typeof secrets?.clear === "function"
          ? h(
              ui?.Button ?? "button",
              {
                type: "button",
                variant: "ghost",
                onClick: () =>
                  void secrets
                    .clear(SLOT)
                    .then(() => setNote("Key removed."))
                    .catch(() => setNote("Couldn’t remove the key."))
                    .finally(() => void refreshSecret()),
              },
              "Remove key",
            )
          : null,
        note ? h("span", { role: "status" }, note) : null,
      ),
      ui?.Field
        ? h(
            ui.Field,
            {
              label: "Words to get right",
              description: "Names and terms you say often, separated by commas.",
            },
            wordsInput,
          )
        : h("label", null, "Words to get right", wordsInput),
      toggle,
    );
  }

  ctx.speech.registerProvider({
    id: PROVIDER_ID,
    label: "OpenAI (Dictate)",
    description: "Use your own OpenAI API key. Audio goes to OpenAI while you speak.",
    order: 10,
    status: () => secret,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async connect(request, { signal }) {
      const hints = pendingHints;
      pendingHints = undefined;
      if (secret === "needs-setup") return { outcome: "failed", reason: "missing_credentials" };
      try {
        return await connectOpenAI({
          request: (input) => ctx.host.request(input),
          offer: request.offer,
          delay: request.delay ?? settings.delay,
          hints,
          timeoutMs: request.timeoutMs,
          signal,
        });
      } catch {
        // No saved key, or the request never reached OpenAI.
        void refreshSecret();
        return {
          outcome: "failed",
          reason: secret === "ready" ? "service_error" : "missing_credentials",
        };
      }
    },
    Settings: ProviderSettings,
  });

  // ---- word list from what is on screen
  const gatherHints = (props) => {
    const own = splitWords(settings.words);
    const fromConversation = [];
    let place = "";
    if (settings.useConversation) {
      try {
        for (const person of props.recipients ?? []) fromConversation.push(person?.name);
        const channel = props.session?.channels?.get?.(props.channelId);
        if (channel && typeof channel.name === "string") {
          place = channel.name;
          fromConversation.push(channel.name);
        }
        const rows = props.session?.channels?.window?.(props.channelId)?.rows;
        if (Array.isArray(rows)) {
          const text = rows
            .slice(-40)
            .map((row) => (typeof row?.content === "string" ? row.content : ""))
            .join("\n")
            .slice(-12000);
          fromConversation.push(...unusualTerms(text));
        }
      } catch {
        // Context is a bonus; dictation works without it.
      }
    }
    const keywords = mergeKeywords([own, fromConversation]);
    const prompt = place
      ? `A chat message dictated in the Buzz app, in the conversation “${cleanKeyword(place)}”.`
      : "A chat message dictated in the Buzz app.";
    return { prompt, keywords };
  };

  // ---- the button in the message box toolbar
  const icon = (active) =>
    h(
      "svg",
      {
        width: 16,
        height: 16,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
      },
      active
        ? h("rect", { x: 4.5, y: 4.5, width: 7, height: 7, rx: 1.5, fill: "currentColor", stroke: "none" })
        : [
            h("rect", { key: "m", x: 2.5, y: 1.5, width: 4, height: 7, rx: 2 }),
            h("path", { key: "a", d: "M1 7a3.5 3.5 0 0 0 7 0M4.5 10.5v2.5" }),
            h("path", { key: "t", d: "M10.5 5h4.5M10.5 8h4.5M10.5 11h3" }),
          ],
    );

  function Dictate(props) {
    const [state, setState] = useState("idle");
    const [preview, setPreview] = useState("");
    const [problem, setProblem] = useState("");
    const run = useRef(undefined);
    const latest = useRef(props);
    latest.current = props;
    const clearProblem = useRef(undefined);

    const say = useCallback((message) => {
      setProblem(message);
      clearTimeout(clearProblem.current);
      clearProblem.current = setTimeout(() => setProblem(""), 8000);
    }, []);

    // Leaving the conversation ends the listen without typing anything.
    useEffect(
      () => () => {
        clearTimeout(clearProblem.current);
        clearTimeout(run.current?.limit);
        run.current?.cancel();
      },
      [],
    );

    const start = () => {
      if (run.current) return;
      const status = ctx.speech.status();
      const mine = ctx.speech.backend() === providerKey;
      if (status === "unavailable" || (!mine && status === "needs-setup")) {
        say("Choose a provider in Settings → Speech to text.");
        void notices?.show({
          title: "Dictate needs one step",
          description: "Open Settings → Speech to text and choose OpenAI (Dictate).",
        });
        return;
      }
      if (mine && secret === "needs-setup") {
        say("Add your OpenAI key in Settings → Speech to text.");
        void notices?.show({
          title: "Dictate needs your OpenAI key",
          description: "Open Settings → Speech to text and choose Add OpenAI key.",
        });
        return;
      }
      setProblem("");
      setPreview("");
      pendingHints = gatherHints(latest.current);
      const token = { stop() {}, cancel() {} };
      run.current = token;
      const limit = setTimeout(() => token.stop(), MAX_LISTEN_MS);
      token.limit = limit;
      const scope = latest.current.scope;
      const community =
        typeof scope === "string" && /^(wss|https):\/\//.test(scope) ? scope : undefined;
      const current = ctx.speech.listen({
        ...(community ? { community } : {}),
        delay: settings.delay,
        onText: (text) => setPreview(text),
        onEnd: (text) => {
          const now = latest.current;
          const typed = now.insertText(`${text} `);
          if (typed) now.focus();
          else {
            void ctx.host.writeClipboardText?.(text);
            say("Couldn’t type here. The text is on your clipboard.");
          }
          setPreview("");
        },
        onError: (_failure, message) => say(message || "Dictation failed."),
        onState: (next) => {
          if (next === "idle" && run.current === token) {
            run.current = undefined;
            clearTimeout(limit);
          }
          setState(next);
        },
      });
      token.stop = current.stop;
      token.cancel = current.cancel;
    };

    const active = state !== "idle";
    const label = active ? "Stop dictating and type the text" : "Dictate (talk to type)";
    const onClick = () => (run.current ? run.current.stop() : start());
    const button = ui?.IconButton
      ? h(ui.IconButton, {
          icon: icon(active),
          "aria-label": label,
          title: label,
          size: "sm",
          variant: active ? "destructive" : "ghost",
          "aria-pressed": active,
          disabled: props.disabled && !active,
          onClick,
        })
      : h(
          "button",
          {
            type: "button",
            "aria-label": label,
            title: label,
            "aria-pressed": active,
            disabled: props.disabled && !active,
            onClick,
          },
          icon(active),
        );
    const tail = preview.length > 60 ? `…${preview.slice(-60)}` : preview;
    const note = problem
      ? problem
      : state === "starting"
        ? "Starting…"
        : state === "listening"
          ? tail || "Listening…"
          : "";
    return h(
      "span",
      { style: { display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 } },
      button,
      note
        ? h(
            "span",
            {
              role: "status",
              "aria-live": "polite",
              title: problem || preview,
              style: {
                fontSize: 12,
                opacity: 0.8,
                maxWidth: 320,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              },
            },
            note,
          )
        : null,
    );
  }

  ctx.conversation.registerTool({
    id: "dictate",
    title: "Dictate",
    order: 11,
    component: Dictate,
  });
}
