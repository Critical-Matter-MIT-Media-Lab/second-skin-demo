# Second Skin — public demo

An interactive demo of the Second Skin design tool, from the study of the same
name at the MIT Media Lab's Critical Matter Group. Open it here:

**https://critical-matter-mit-media-lab.github.io/second-skin-demo/**

Compose a piece on the reference figure — outline, pattern, and a body-derived
input map — turn it around, and walk the session through to the end.

## What this is not

It is a demo, so nothing behind the interface is real. It contacts no scanner
and no session API, writes no file, no database and no browser storage, and
keeps nothing after the tab is closed. The scan step completes on a timer. Where
the interface says a design has been saved or sent to the machine, it has not:
that wording belongs to the study build and is kept so the demo reads the way
the real session did.

The demo mode is a constant in the source, not a URL parameter, so no address
can switch it off.

## Where it comes from

Built from the study's private repository, which stays private — it carries body
scans of named people, and git history keeps them after a delete. Only files the
two pages actually load are copied here, so a scan is never a candidate for
publication rather than being excluded by a rule someone could get wrong. No
participant's data of any kind is in this repository.

The preview meshes are meshopt-compressed (2.0 GB to 356 MB); GitHub Pages
refuses to publish a site over 1 GB. Three.js decodes them with `MeshoptDecoder`.

This repository is a published build. Edits made here do not reach the study.
