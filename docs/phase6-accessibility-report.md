# Taskiefy Phase 6 Accessibility and Responsive Design Report

## 1. Executive summary

Phase 6 fixed keyboard focus loss after an edited row was replaced, associated custom error messages with their fields, and made task search results available through a live status region. It strengthened form control borders and checked reflow down to 320 CSS px. Taskiefy's visual identity, API, and database schema were preserved.

## 2. Accessibility objectives

Make the account forms and workspace operable by keyboard. Give invalid fields clear text feedback, keep focus predictable through dialogs and data refreshes, and preserve the readability of layouts and controls on narrow screens and with larger text.

## 3. Testing environment and methodology

| Component | Environment or method |
| --- | --- |
| Browser | Headless Chrome 158.0.8127.107 on macOS 15.6.1 arm64 |
| Automated audits | Lighthouse 13.6.0 and axe-core 4.14.0 |
| Browser interactions | Playwright 1.62.1 with native Chrome keyboard events and viewport controls |
| Server | PHP 8.5.12 development server and PostgreSQL 17.10 in an isolated test instance |
| Lighthouse profiles | Navigation mode, desktop preset and default mobile profile, simulated throttling, cold HTTP cache |
| Authenticated measurements | A disposable account with 12 tasks and two active goals with progress. The runner preserved the session, verified the final URL, and checked that workspace data was present |
| Comparison | One desktop and one mobile audit per page at each stage, with a second mobile performance run on Dashboard and My Tasks |

The [sanitized measurement file](accessibility/phase6-measurements.json) contains the audit results, network transfer checks, contrast probe, and interaction evidence. It omits page captures, credentials, and session information.

## 4. Initial accessibility audit

Taskiefy already provided semantic headings, named landmarks, labelled controls, a skip link, visible focus styles, native dialogs, and text alongside colored statuses. The app uses no interface animations. Lighthouse scored all six pages at 100 in both profiles. Axe-core found no rule violations in 16 sampled states, while flagging color contrast for manual review in nine. Targeted browser checks exposed problems that the page scores did not show.

## 5. Identified accessibility issues

| Finding | Baseline observation |
| --- | --- |
| Focus after editing a task | Saving through the keyboard refreshed the list and left focus on the page body |
| Custom password mismatch | Focus reached the confirmation field, but the field lacked `aria-invalid` and a reference to the displayed error |
| Task search feedback | The visible result changed without a persistent status region for the result count or empty state |
| Control separation | The input border measured 2.62:1 against its blue fill. A secondary button border measured 1.89:1 against the same fill |
| Increased text and compact layout | A fixed root text size bypassed the browser's default font size, and the account name used ellipsis when its space ran out |

## 6. Implemented improvements

- Added required-field instructions and persistent, field-linked custom errors. Correcting a field clears its invalid state. Native labels, autocomplete, and browser validation continue to apply.
- Added a dedicated search status for loading and results, including the number of tasks on the current page. Failed sections expose their error as an alert and retain their retry button.
- Preserved native dialog focus return. When a save or refresh removes the focused control, the view heading provides a fallback. Pagination and retries recover focus if their controls disappear or are disabled during a request.
- Increased border and placeholder contrast while retaining the existing colors. The input and secondary button border now measure 4.61:1 against the blue fill and 4.36:1 against the lavender surface. Sampled placeholder text measured 5.86:1 against the blue fill, and the existing purple focus outline measured 4.90:1 against lavender.
- Allowed the root text size to follow browser preferences, let longer account labels wrap, allowed the desktop sidebar to scroll when necessary, and set a 44 CSS px minimum height for buttons on coarse pointers.

## 7. WCAG 2.2 requirements evaluated

| Criteria | Scope and evidence |
| --- | --- |
| 1.1.1, 1.3.1 | Checked decorative imagery, landmarks, headings, names, and form label relationships |
| 1.4.3, 1.4.11 | Checked automated text contrast and manually sampled control boundaries, placeholders, the focus outline, and text colors |
| 1.4.4, 1.4.10 | Checked a 200% text-size simulation and reflow down to 320 CSS px |
| 2.1.1, 2.1.2 | Operated forms and navigation with browser keyboard input and checked Escape on applicable dialogs |
| 2.4.1, 2.4.2, 2.4.3, 2.4.7, 2.4.11 | Checked skip-to-content, titles, focus order and return, and visible focus in sampled flows |
| 2.5.8 | Checked sampled enabled button dimensions against the 24 × 24 CSS px minimum |
| 3.3.1, 3.3.2, 3.3.3 | Checked custom error identification, instructions, and corrective guidance in representative forms |
| 4.1.2, 4.1.3 | Checked programmatic control state and status or alert markup. Spoken output still needs screen-reader verification |

The criteria above define the scope of the review. [W3C Web Content Accessibility Guidelines 2.2](https://www.w3.org/TR/WCAG22/).

## 8. Before-and-after Lighthouse accessibility

| Page | Desktop before → after | Mobile before → after |
| --- | --- | --- |
| Login | 100 → 100 | 100 → 100 |
| Registration | 100 → 100 | 100 → 100 |
| Dashboard | 100 → 100 | 100 → 100 |
| My Tasks | 100 → 100 | 100 → 100 |
| Goals | 100 → 100 | 100 → 100 |
| Progress | 100 → 100 | 100 → 100 |

## 9. Responsive testing

Each viewport was checked against Login, Registration, Dashboard, My Tasks, Goals, and Progress with populated task and goal lists. The runner checked document width, enabled button dimensions, and bounds and horizontal overflow for the task, goal, and progress dialogs. It also checked the collapsed navigation's keyboard open and Escape behavior where the menu appears.

| Viewport | Pages | Dialogs | Result |
| --- | --- | --- | --- |
| 320 × 900 CSS px | 6 of 6 | 3 of 3 | Pass |
| 375 × 900 CSS px | 6 of 6 | 3 of 3 | Pass |
| 390 × 900 CSS px | 6 of 6 | 3 of 3 | Pass |
| 768 × 900 CSS px | 6 of 6 | 3 of 3 | Pass |
| 1024 × 900 CSS px | 6 of 6 | 3 of 3 | Pass |
| 1440 × 900 CSS px | 6 of 6 | 3 of 3 | Pass |
| 844 × 390 CSS px landscape | 6 of 6 | 3 of 3 | Pass |
| 768 × 900 CSS px at 200% text size | 6 of 6 | 3 of 3 | Pass |

## 10. Keyboard navigation results

The browser runner completed a keyboard-only walkthrough using Tab, Enter, Space, Escape, and native select typeahead. It registered and signed in, corrected a password mismatch, toggled password visibility, used the skip link, created and edited a task, completed it, searched and filtered the list, created a goal, recorded progress, and logged out. It verified opener focus after Escape and fallback heading focus after the task row changed. With reduced motion emulated, Chrome found zero active document animations in the tested workspace state.

A screen-reader walkthrough was unavailable in this verification environment. Chrome keyboard and markup checks are the evidence for the interactions above.

## 11. Automated accessibility testing

Axe-core checked the six pages and the task edit and progress dialogs at 320 and 1440 CSS px. It reported zero violations before and after across the 16 states per stage. Nine states in each stage returned color contrast as needing review. Manual samples verified the changed control borders and selected text and focus colors. The remaining gradient and blended states still need broader visual review.

The interaction probes separately recorded focus moving from `BODY` to `tasks-heading` after saving, a programmatically identified password mismatch after the change, and the presence of a task results live region.

## 12. Regression testing results

| Suite | Phase 5 passed | Phase 6 passed | Phase 6 failed |
| --- | --- | --- | --- |
| PHP integration checks | 322 | 322 | 0 |
| PHP unit checks | 15 | 15 | 0 |
| Observability checks | 47 | 47 | 0 |
| Browser journeys | 4 | 6 | 0 |
| Chrome regression groups | 23 | 23 | 0 |
| Database outage groups | 2 | 2 | 0 |
| PHP and JavaScript syntax | Pass | Pass | 0 |

An earlier Chrome regression run found that the visible task empty state and live announcement used identical wording. The live region now uses a shorter message. The visible message and existing regression assertion were preserved, and the complete rerun passed.

## 13. Performance regression results

The table uses medians of two mobile measurements for each workspace page and stage. Phase 5 values come from its saved measurement artifact. The two Phase 6 columns were audited on the same isolated setup before and after the accessibility changes.

| Mobile page | Metric | Phase 5 | Phase 6 before | Phase 6 after |
| --- | --- | --- | --- | --- |
| Dashboard | Performance score | 100 | 100 | 100 |
| Dashboard | FCP (ms) | 903 | 904 | 904 |
| Dashboard | LCP (ms) | 1510 | 1515 | 904 |
| Dashboard | TBT (ms) | 0 | 0 | 0 |
| Dashboard | CLS | 0 | 0 | 0 |
| My Tasks | Performance score | 100 | 100 | 100 |
| My Tasks | FCP (ms) | 903 | 902 | 903 |
| My Tasks | LCP (ms) | 1509 | 1507 | 1659 |
| My Tasks | TBT (ms) | 0 | 0 | 0 |
| My Tasks | CLS | 0.0055 | 0.0055 | 0 |

My Tasks median mobile LCP was 151 ms higher than Phase 5. The final Dashboard LCP matched FCP at about 904 ms. The first post-change Dashboard run measured a median around 1660 ms. The variation leaves the Dashboard LCP improvement uncertain.

Initial API counts remained 4 for Dashboard and 3 for My Tasks, including the session check. Warm static transfers were 3,551 bytes before and 3,551 bytes after per workspace navigation, with eight 304 responses. That retains the Phase 5 reduction of 94.3% against its original 62,259-byte sample. Cold static transfer changed from 63,449 to 66,364 bytes. These are local browser transfer measurements and do not establish a production latency effect.

## 14. Changed files

| Files | Changes |
| --- | --- |
| `public/app.php`, `public/login.html`, `public/register.html` | Form instructions, error descriptions, focus destinations, and task search status |
| `public/js/auth.js`, `public/js/goals.js`, `public/js/tasks.js`, `public/js/ui.js` | Field validation feedback, focus recovery, and announcements |
| `public/styles.css` | Contrast, text sizing, wrapping, and responsive controls |
| `tests/browser.cjs` | Keyboard-only and responsive regression journeys |
| `README.md` | Accessibility features and instructions for testing |
| This report and `docs/accessibility/phase6-measurements.json` | Findings, results, and sanitized test evidence |

## 15. Known limitations

The results cover scoped Chrome checks. Safari, Firefox, real touch hardware, browser-toolbar zoom, and independently tested screen-reader output remain unverified. The 200% test set the document's root text size to 32 px at a 768 CSS px viewport. Reflow was separately tested at 320 CSS px. The audits and keyboard checks do not establish full WCAG conformance.

## 16. Reproduction instructions

1. Prepare `task_manager_test` using `php tests/run.php`. Follow the [README browser setup](../README.md#browser-journeys) and run `node tests/browser.cjs` with Playwright on `NODE_PATH`.
2. Use the [Lighthouse procedure](../README.md#performance-testing) for all six pages. Run desktop and mobile audits, preserve the authenticated session on the workspace pages, verify the final URL, and repeat mobile Dashboard and My Tasks for performance comparisons.
3. To reproduce axe checks, load axe-core in your local browser automation session with `page.evaluate(axe.source)`. Run `window.axe.run()` with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa`. Audit both public forms, all four workspace pages, and the task edit and progress dialogs at 320 and 1440 CSS px.
4. Run `php tests/unit.php`, `php tests/run.php`, and `php tests/observability.php`. Repeat the isolated outage procedure from the [QA report](phase3-qa-report.md#14-reproduce-the-tests) if the local outage runner is unavailable. Use the [syntax commands](../README.md#syntax-and-manual-checks) to verify PHP and JavaScript.
5. Review focus, spoken feedback, contrast on gradient backgrounds, and browser zoom manually on each platform you support. Use synthetic accounts for any shared output.
