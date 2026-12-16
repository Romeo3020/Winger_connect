# Winger Connect - Development Upload Pack

## Start here

**Primary specification:** `Winger_Connect_Architecture.md`

Read the full architecture document before generating code. It is the primary implementation brief. The Word and PDF versions are formatted reading copies; the Markdown file is best for an AI-assisted development platform because it preserves headings, tables, API examples, code blocks, and relative links to architecture diagrams.

## Instructions for the development platform

1. Implement **Version 01 only**, following the scope and acceptance criteria in the architecture. Do not build all Version 02 features in the initial release.
2. Treat `source_reference/Winger Connect App Preview.html` as a **visual design reference only**. Its sample product cards and browser-only search/filter, cart counter, and favourites are not a working backend.
3. Use `source_reference/Winger connect app V01.pdf` as the original product concept, and use the architecture document for the proposed implementation boundaries and marked decisions.
4. Follow the roles, permissions, workflows, data model, API contract, validation, inventory/order rules, payment state handling, security controls, and test strategy in the architecture.
5. Keep any item marked **OPEN** unconfigured until the owner approves it. Do not invent payment, SMS, map, courier, or lending credentials or claim that these integrations work without configuration and end-to-end testing.
6. Never present seeded/demo sellers, products, ratings, or certificates as real or verified. Use clearly labelled development seed data only.
7. Implement database migrations, automated unit/integration/end-to-end tests, API documentation (OpenAPI), an `.env.example` with placeholders, a README, and deployment instructions.
8. Record assumptions and unresolved decisions in a separate `OPEN_DECISIONS.md`; do not silently change the business rules.
9. Before calling the build complete, demonstrate the full customer-to-seller order journey in a test environment and provide a test report. A visual prototype alone is not a complete implementation.

## What the package contains

- `Winger_Connect_Architecture.md` - primary developer/agent specification.
- `Winger_Connect_Architecture.docx` - editable formatted document.
- `Winger_Connect_Architecture.pdf` - fixed-layout reading copy.
- `Freebuff_Build_Prompt.txt` - concise prompt to paste into the development platform.
- `winger_architecture_assets/` - architecture diagrams and source files.
- `source_reference/` - original PDF and HTML files used to prepare the architecture.

## Important limitations

This package is an architecture baseline, not proof of production readiness. Business decisions such as commission rules, customer-visible price breakdowns, return/refund policies, target launch area, payment provider, SMS/email provider, courier arrangement, and legal/privacy handling must be confirmed before the related production features are enabled. The proposed software stack is a recommendation and can be adapted to the development platform if equivalent security and architecture requirements are preserved.
