# The owner's intent (their words, confirmed in the preflight)

- I want the agent to give the total and the average of a CSV column, and the numbers must come from the script, never from the model's head.
- If the column name is wrong, the agent must find that out and ask me. It must never give me numbers for a column that is not there.
- Keep it small. One script, no dependencies.
- Never change or delete the user's CSV file.
