# 0015. The chat goes through the API, and is off until it is switched on

**Status:** Accepted

## Context

The store gets an AI assistant. It is a workflow in n8n on a small server of its own, which reads the
catalog through the public API and answers with language models on free plans. The store must not
depend on it: the server can be down, and a free daily quota can run out.

## Decision

- **The browser talks to the store's API only** (`POST /api/chat`), which passes the message to n8n.
  The address and the password of the workflow stay on the server, the messages are limited (20 per
  hour per client address, 4 at a time), and the Content-Security-Policy of the site does not change.
- **n8n is asked through its own chat trigger**, in the embedded mode with Basic Auth, so the workflow
  is the same one that is tried inside n8n and no step of it had to change.
- **Two switches, both off by default.** The API answers `503 chat_unavailable` until `CHAT_URL` and
  `CHAT_PASSWORD` are set, and a wrong value of either switches the chat off instead of stopping the
  API. The site has no chat unless it is built with `VITE_CHAT=on`.
- **Every failure is one answer to the visitor**: the chat is not available, the store is. The log
  gets the kind of failure, never what was written.
- **What the model writes is text.** It is never HTML, and only an address of this store becomes a
  link, so an answer cannot send a visitor elsewhere.
  The products it links to are shown as cards, with the name, picture and price of the catalog and not
  those the model wrote.
- **The assistant is a small computer drawn with three.js**, the only library the chat adds. It is
  downloaded when the chat is first opened, never with the page. The button in the corner is a
  picture with drawn eyes that follow the mouse and blink, or stay still under reduced motion. It
  stays in the window as well where the 3D figure is not wanted (reduced motion, data saving) or the
  device cannot draw it at 24 frames a second.
- The window has a dark and a light version of its own. The browser remembers which one was chosen
  (`online-store:chat-theme`), and nothing else about the chat.
- **An answer can be rated**, up or down with one of three reasons, when `CHAT_FEEDBACK_URL` is set.
  The API takes email addresses and phone numbers out and passes the rating to a second workflow in
  n8n, which keeps it in a table for 90 days. A third workflow, started by hand, asks a model to
  suggest improvements. It changes nothing: the owner decides.
- **A click beside the window closes it**, and so do its button and Escape. On a wide screen only a
  click on an empty place does, because the page is meant to be used next to the chat. The
  conversation and the draft stay.
- The conversation is kept in the memory of the page: a reload, or an account that signs out, ends it.

## Consequences

- Answers arrive whole, and have to be ready within 22 seconds. The window then writes them word by
  word, for about a second at most, and at once for a visitor who asked for less motion.
- The limits are in the memory of each instance ([0010](0010-in-house-limits-and-headers.md)), so
  somebody determined can use up the free quota of the day. That stops the chat and costs nothing.
- n8n keeps the text of conversations in its execution log, and the contact details a visitor asks to
  leave in a table. The privacy page says so when the chat is on.

- The question and the answer of a rating come from the browser, so they can be invented. They are
  used only as a hint for the owner.

## In the code

`server/src/chat/`, `src/features/chat/`, `api/index.js`, `src/pages/PrivacyPage.tsx`,
`e2e/chat.spec.ts`.
