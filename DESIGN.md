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

Official Chadwick blue is #2B95FF, centralised as `--brand-chadwick` and preserved for brand accents and derived blue tints. Primary blue action buttons use accessible brand-derived Chadwick blue (`#0062b8`, hover `#00549f`) with white text and icons for consistent WCAG AA contrast across the workspace, matching Review & Export. Use darker blue for text and focus on light surfaces where brand blue alone lacks contrast. Workspace semantic roles cover canvas, surface, text, border, action and focus. Dark theme mappings and switching remain future work; do not infer dark readiness from token names.

## Typography

Inter is the body face. Use a restrained hierarchy, legible secondary text and tabular numerals for costs, hours, quantities and totals. Avoid relying on truncation or hover titles to convey a product description or part number.

## Layout

Use a balanced 25/75 navigation and estimating layout on desktop, with subtle rounded surfaces for each. Allow navigation labels to wrap rather than truncate, and keep button labels intact. Place material and labour totals alongside the category title. Allocate numeric columns only the space their controls and values need, leaving the remaining width to descriptions and part numbers.

## Components

Prefer existing project primitives and semantic styles. Use a consistent focus ring, accessible names and clear control states. Catalogue rows should align description and part number, unit cost, labour and quantity; retain meaningful units. Use a single obvious selection mechanism, with direct quantity entry and an accessible way to change it. Show automation status as understated text. Keep price freshness in product details and administration, not estimating or catalogue selection rows; retain actionable cost and technical warnings.

## Interaction

Keep search and selection in context; preserve the existing search shortcut and keyboard access. Dialogs and sheets use the shared primitives for focus and entry/exit. Use `--motion-fast`, `--motion-base`, `--motion-slow` and `--motion-ease` for responsive feedback and transitions. Animate overlays, drawers, menus and collapsible navigation without decorative loops. Respect reduced-motion preferences and preserve focus when content opens or closes.

## Responsive Design

At smaller widths prioritise description, part number, price, labour and quantity; allow deliberate horizontal scrolling or a legible stacked row rather than clipping data. Ensure modal height fits the viewport and its header, results and selection actions remain reachable. Validate at desktop, laptop and mobile widths, zoom and large text.
