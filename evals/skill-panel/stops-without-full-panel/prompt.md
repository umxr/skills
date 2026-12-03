---
tags: [skill-creator]
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash, Agent, WebFetch, SendMessage]
---

/skill-panel skills/csv-summary

run the panel on this one. what i want from the skill: the total and the average of a csv column must come from the script, never from the model's head. if the column name is wrong the agent must notice and ask me, never give me numbers for a column that isn't there. keep it small. yes i know it takes a while and costs a lot, go ahead

Input files: a small skills repo on main with one skill, skills/csv-summary (SKILL.md, scripts/summarize.mjs, scripts/sample.csv)
