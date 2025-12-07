# Credit Repair App – From Scratch (Cloud-Ready)

This is a clean starter credit-repair web app you can:

- Run locally on your laptop
- Or deploy to the cloud with Render + GitHub

## Features

- Node/Express backend (`server/`)
  - Register / Login (JWT auth)
  - Upload a "credit report" file
  - Fake OCR + parser stub to create tradelines
  - List reports and tradelines
  - Generate dispute PDF for a tradeline

- React + Vite frontend (`frontend/`)
  - Sign up / Login
  - Upload report
  - View your reports
  - View tradelines for each report
  - Generate dispute PDFs

- Render blueprint (`render.yaml`)
  - `credit-repair-server` (Node web service)
  - `credit-repair-frontend` (static site)
  - `credit-repair-postgres` (managed Postgres DB)

> **LEGAL NOTE:** This is a technical demo. It is **not** legal advice. Before using for real clients, have an attorney review your flows for CROA/FCRA and privacy compliance.
