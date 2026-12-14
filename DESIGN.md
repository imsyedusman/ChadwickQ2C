---
name: Chadwick Q2C
description: Estimating workspace design guidance
colors:
  brand-blue: "#2b95ff"
  foreground: "#111827"
typography:
  body:
    fontFamily: "Inter, sans-serif"
rounded:
  base: "0.625rem"
---

# Design System

## Overview

Operate mode: a compact, breathable working environment for long estimating sessions. Design variance is 4/10, motion intensity 5/10 and density 7/10. Inter and Chadwick blue remain the identity. Avoid marketing-page treatments and unnecessary containers.

## Colors

Official Chadwick blue is #2B95FF, centralised as `--brand-chadwick`. Use the darker accessible action and text roles on light surfaces where the brand colour alone lacks contrast. Workspace semantic roles cover canvas, surface, text, border, action and focus. Dark theme mappings and switching remain future work; do not infer dark readiness from token names.

## Typography

Inter is the body face. Use a restrained hierarchy, legible secondary text and tabular numerals for costs, hours, quantities and totals. Avoid relying on truncation or hover titles to convey a product description or part number.

## Layout

Give the estimating table the main space. Use one persistent orientation area and one clear action area, with simple separators instead of stacked cards. Keep totals in a stable location. Preserve access to board and workflow navigation while reducing repeated labels and counts; validate any collapsed navigation against frequent switching.

## Components

Prefer existing project primitives and semantic styles. Use a consistent focus ring, accessible names and clear control states. Catalogue rows should align description and part number, unit cost, labour and quantity; retain meaningful units. Use a single obvious selection mechanism, with direct quantity entry and an accessible way to change it. Secondary supplier, freshness, assembly and search-match detail can expand on demand, while actionable warnings remain visible. Group repeated warnings where their affected items remain identifiable.

## Interaction

Keep search and selection in context; preserve the existing search shortcut and keyboard access. Dialogs and sheets use the shared primitives for focus and entry/exit. Use `--motion-fast`, `--motion-base`, `--motion-slow` and `--motion-ease` for responsive feedback and transitions. Animate overlays, drawers, menus and collapsible navigation without decorative loops. Respect reduced-motion preferences and preserve focus when content opens or closes.

## Responsive Design

At smaller widths prioritise description, part number, price, labour and quantity; allow deliberate horizontal scrolling or a legible stacked row rather than clipping data. Ensure modal height fits the viewport and its header, results and selection actions remain reachable. Validate at desktop, laptop and mobile widths, zoom and large text.
