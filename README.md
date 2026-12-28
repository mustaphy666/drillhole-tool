# Geomodel drillhole tool

**[Open the tool](https://mustaphy666.github.io/drillhole-tool/)** in your browser, on a phone or computer.

Takes a drilling project from raw files to a finished report, in a web browser. No installation, and your files stay on your device.

**Early version.** It has been tried on two complete real projects and a few smaller data sets, not by working geologists. Check its results before you use them for anything that matters. [Suggestions are welcome](CONTRIBUTING.md).

1. **Files:** add the hole locations, directions, rock types, sample results and (optionally) the lab's original files, as CSV or Excel.
2. **Check:** lists mistakes in the drilling tables and results that do not match the lab, and says what was done about each. It also draws control charts for standards, blanks and repeats, and names the samples a failed one may affect.
3. **Sections and Logs:** a map, cross-sections and a log of each hole, with rock types and grades.
4. **Estimate:** a rough figure for how much mineralised rock there is and at what grade. For learning only. It is not a JORC resource or reserve, which needs a Competent Person's sign-off.
5. **Report:** a PDF with the main intersections, the rough estimate, map, sections at a true scale, logs and data check. Also CSV files for other software.

## Start
1. [Open the tool](https://mustaphy666.github.io/drillhole-tool/). To use a copy of your own instead, download this project (the green Code button, then Download ZIP), unpack it and open `app/index.html` in a browser on a computer. It starts with a made-up sample project with planted mistakes, so you can look around first.
2. Under **Files**, add your own files, all at once if you can. The tool works out what each one holds, then lists what it has, what is missing and what that means. If it guesses wrong, choose the right file type or column there.
3. Under **Check**, look at what it found. It never changes your files. Correct the original, then add it again.

| File | Columns |
|---|---|
| Hole locations (collar) | hole ID, easting, northing, elevation, depth |
| Hole directions (survey) | hole ID, depth, azimuth, dip |
| Rock types (geology), optional | hole ID, from, to, rock type |
| Sample results (assay) | hole ID, from, to, sample ID, results with their unit, such as `Au_ppm` |
| Lab's original results, optional | as the lab sent them |

The `samples` folder has an example of each. The page loads its font from Google. Nothing in your files is sent anywhere, and they are forgotten when you close the page.

## Limits of the estimate
- It is for learning only. Never report it, or decide to spend money because of it.
- The tonnes depend mostly on where the ore zone is drawn, and the tool only suggests a zone. On a real copper project with a published ore outline, its suggested zone held about a sixth of the rock in that outline. Change the zone using what is known about the geology.
- It handles one layer at a time. Folded, faulted, branching or pipe-shaped ore does not fit.
- Read the reasons it lists for not relying on the figure.

## How it works things out
- Hole paths: minimum curvature.
- Intersections: samples at or above the cut-off, joined across short low-grade parts while the average stays at or above it. Weighted by length, measured along the hole.
- Below the lab's limit counts as half the limit. Unsampled parts count as zero.
- Two tests of one element: when the first is over its range, or in the top quarter of it, the second test is used.
- Control samples: standards fail beyond three standard deviations of the certified value, and two of three in a row beyond two on one side are a warning. Without a certified value, only results far from the rest are flagged. Blanks fail above 5 times the lab's lower limit. Repeats should agree within 10% (lab), 20% (coarse) or 30% (field) of their average for 90% of pairs. All these limits are starting values.
- Sections: holes are grouped by where they start. The direction comes from the holes' azimuths and can be changed. Scattered holes get evenly spaced sections.
- Estimate: the ore is one layer, with a start and an end in each hole. The tool suggests them (the part of the hole with the most metal above the edge grade, lined up with the other holes) and the user can drag or type changes. Between holes, position and thickness are inverse distance squared averages, and a hole without the zone thins it to nothing. All samples inside count, rich or poor. Tonnes are volume times density (2.7 unless changed). It is repeated without each hole, and at other slopes if the holes do not show the slope, to give a range. The page lists reasons not to rely on the figure.
- Lengths can be in metres or feet.

## What it does not do
3D models, reportable (JORC) resources, pit design, or changes to your files.

## Checked so far
Made-up layers of known size: tonnes within 3% for flat layers and one sloping at 45°, and 17% too high for one sloping at 60°, where the tool also reached further down the slope than the made-up layer did. The sample project: metal within 15% of the rule that made it.

The Tasmanian project below has a published historical figure of about 14 million tonnes at 0.20% tin left in the Aberfoyle mine, but the drilling also tested ground beyond the old workings, so the two do not cover the same rock and it is not a check of the estimate.

A complete Australian tin project (Mineral Resources Tasmania, EL27/2004: 12 holes, 1,473 m, 1,206 samples, with rock types). The company's report lists nine intersections, and the tool gets the same grade over each of those depths. With the starting settings five come out exactly as published. Three single-metre ones are joined to lower samples next to them, so they come out longer, and one needs 4 m of low grade allowed inside. Three of the nine first came out too low, which led to the rule for results near the top of a test's range. The file holds 92 check samples without saying what they are. The tool separated 60 repeats and four different standards, and the report says four standards were used. The averages of three match their certified values within 3%. The fourth has too little tin to compare.

The control charts were compared with a published worked example (30 standards, 30 blanks, 284 pairs): same average difference from the certified value (-7.08%), same two failed blanks.

Another complete project: the Babbitt copper-nickel data (399 holes, 35,616 samples, in feet) that comes with the open source PyGSLIB tutorial. It has no rock type file or lab files, so those parts were not tested on it. Inside the tutorial's own ore outline (a 3D shape), the average of the samples equals the published 0.2415 % Cu. Its volume is a real check of tonnes: given only where that shape starts and ends in each of the 340 holes, and a reach of 900 ft, the tool's tonnes are 10% below the shape's in total, and 3% below over the ground both cover. With the shorter reach the tool suggests (540 ft) it leaves out more ground between and beyond the holes and is 33% below. The suggested zone (from 0.3 % Cu) is much smaller than that shape, because where ore ends is a decision, not a calculation. The grade in the tool's blocks is about 6% above the published block average.

## For developers
- `app/read.js` and `app/check.js` come unchanged from the assay checker. `drill.js` holds the data checks and calculations, `control.js` the control samples, `estimate.js` the rough estimate, `draw.js` the drawings, `report.js` the PDF, `app.js` the page.
- Tests: `node --test tests/*.test.js`. Sample files: `node samples/make_sample.js`.
