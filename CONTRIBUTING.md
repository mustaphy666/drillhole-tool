# Suggestions and problems

You don't need to write code. Open the **Issues** tab, choose **New issue** and say what you were trying to do, what happened and what you expected.

**Never attach confidential drilling data.** Issues are public. Change the numbers and names first, or copy the headings and two or three made-up lines. Usually that is enough to find the problem.

The most useful things to hear about:
- files the tool could not read, or read wrongly (the column headings help most)
- words or messages that were hard to understand
- results that differ from other software, with the numbers from both
- what a geologist would do differently, above all in the estimate

If you change the code, run `node --test tests/*.test.js` and add a test for what you fixed. The tool uses no libraries, and its messages are in plain language.
