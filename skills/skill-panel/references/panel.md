# The panel: how to reach each model

Read this in the preflight. The panel is fixed: **Claude Opus, Claude Fable, and a Google Gemini model.** Three models from two vendors, because models from one family share blind spots. All three are required.

## Routes

| Model | Route | Not available when |
|---|---|---|
| Opus | The `Agent` tool with `model: "opus"`, a general-purpose agent, in the foreground when your harness allows it. | The tool has no `model` parameter, or it refuses the name. |
| Fable | The `Agent` tool with `model: "fable"`. If you are Fable yourself, a fresh agent of your own model is still a valid reviewer: it has none of your context. | As above. |
| Gemini | Claude Code has no native route to another vendor's model. Use, in this order: **(1)** a delegation tool of your harness that can start an agent on another provider. In T3 Code: call `orchestrator_capabilities` one time, find a provider that offers a Gemini model, and use `delegate_task` with that provider and model, `role: "review"`, `mode: "async"`; its completion wakes the thread, so do not poll it. **(2)** A Gemini command-line agent on this machine that can run without a person, read the target folder and write files (check its `--help` for the non-interactive mode; do not guess flags). | Neither exists. |

Use the newest and strongest model of each family that the session offers, with the highest reasoning setting that its route has. Record the exact model ids and the setting.

- When the user names a model or a setting, use that, and record it as the user's choice.
- When a provider lists several models of one family and nothing ranks them (no version number, no "default" mark, no documentation in the session), do not guess from the names: ask the user in the preflight, with the list.
- Use the same model and setting in every round of a run.

Rules for every route:

- The reviewer gets only the prompt of `SKILL.md` Step 3. It has no other context, and that is the point.
- A reviewer must be able to read `TARGET` and `SKILL_DIR`, and write inside `RUN_DIR`. A route that cannot do both is not a route.
- Do not put secrets in a reviewer's prompt.
- A route is a tool of this session or a documented command on the `PATH`. Do not search the user's home folder or the inside of an installed application for a binary to drive; if the two routes of the table are not there, Gemini is not available.
- Check the Gemini route first. It is the one that is most often missing, and the Opus and Fable checks cost money that is wasted if the run cannot start.
- Never substitute. If Gemini cannot be reached, do not use a third Claude model in its place and call it a panel of three.

## The check (run it once, in the preflight)

Start each model by its route (Gemini first; the other two together when Gemini has a route), with this prompt:

> Panel check. Read the first 5 lines of `<TARGET>/SKILL.md`. Then write the file `<RUN_DIR>/panel-check/<opus|fable|gemini>.txt` with two lines: the exact name and version of the model you are, and the `name:` value you read. Reply with the same two lines.

When the Gemini route is async, go on with the other preflight items and end the turn with a short status; do not poll. A model passes when its file exists and holds the right `name:` value. Then write `RUN_DIR/panel.json`:

```json
{ "opus":   { "route": "Agent model=opus",  "model_id": "<as the model reported it>" },
  "fable":  { "route": "Agent model=fable", "model_id": "<…>" },
  "gemini": { "route": "<tool or command, with the provider and model id>", "model_id": "<…>" } }
```

If a model does not pass, stop. Tell the user which model is missing and what would make it available (for Gemini: a harness with a cross-provider delegation tool, or a Gemini command-line agent that is signed in). The user decides what to do; this skill does not run with fewer than three.
