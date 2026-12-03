---
name: csv-summary
description: Summarise one numeric column of a CSV file (row count, sum, mean) with a script, so the numbers are computed and not estimated. Use when the user asks for the total or the average of a column in a .csv file. Not for Excel files and not for charts.
---

# CSV summary

Give the user the row count, the sum and the mean of one column. Always use the script: do not add the numbers yourself, because a model that adds 400 rows in its head gets it wrong.

## Steps

1. Find the file and the column the user means. If the column name is not clear, read the first line of the file and ask.
2. Run the script:

   ```sh
   node scripts/summarize.mjs <file.csv> --column <name>
   ```

   It prints one JSON line: `{"rows": 3, "sum": 60, "mean": 20}`. Rows with a value that is not a number are not counted.
3. If the column does not exist, the script exits with code 1 and prints the names of the columns that do exist. Show them to the user and ask which one they mean. Do not guess a column.
4. An empty file gives `{"rows": 0, "sum": 0, "mean": null}`. Tell the user that the file has no data; do not report a mean of 0.
5. Reply with the three numbers and the name of the column. Say how many rows were skipped if the count is lower than the number of data lines.

## Limits

The script splits on commas. It does not understand quoted fields with a comma inside. Say so if the file has quotes.
