# TUI Health Meter — proposal status

`health-meter.tsx` in this directory was authored by an OpenCode agent session
(Nemotron 3 Ultra Free via OpenCode Zen) as a sidebar widget showing
per-provider daily token/cost usage against free-tier limits, with color
thresholds (green <75%, yellow 75-95%, red >95%). Pushed here as-is to
preserve the work before that session's rate limit was hit — **not yet
verified against current `dev`**, and known to need adaptation:

## Confirmed stale vs. current `dev` (checked directly, not assumed)

- **Sidebar integration point has moved.** The original plan was to import
  and render `<HealthMeter />` directly inside
  `packages/tui/src/routes/session/sidebar.tsx`, in a `sidebar_footer` slot.
  That file now uses a plugin/slot API instead
  (`pluginRuntime.Slot name="sidebar_footer" mode="single_winner"`), and the
  slot is currently filled by
  `packages/tui/src/feature-plugins/sidebar/footer.tsx` via
  `api.slots.register({ order: 100, slots: { sidebar_footer(...) {...} } })`.
  Because the slot is `single_winner`, the right integration is almost
  certainly extending `footer.tsx`'s existing render output (directory/branch
  + version line) rather than registering a second competing plugin for the
  same slot — but that needs confirming against how `single_winner` actually
  resolves ties/order.
- **Component rendering convention looks outdated.** `health-meter.tsx`
  imports `{ Box, Text }` from `@opentui/core` and presumably renders them as
  JSX components. Current sibling components (e.g. `footer.tsx`) use lowercase
  JSX intrinsics (`<box>`, `<text>`) instead — `@opentui/core` imports
  elsewhere in this package are for types/constants like `TextAttributes`,
  not `Box`/`Text` as markup.
- **Not yet checked**: whether `context/sync.tsx` still exposes per-provider
  token/cost accumulation the way this component expects, and whether
  `session.next.step.ended` is still the real event name in `context/event.ts`.
  Both context modules do still exist under this name, unlike the sidebar
  path above, but the shape wasn't verified line-by-line.

## Original design intent (preserved from the source skill's INTEGRATION.md)

Free-tier limits table, per-provider (`opencode`/`opencode-go`: 1M tokens,
$10/day; `anthropic`: 100K tokens, $5/day; `openai`: 200K tokens, $5/day;
`openrouter`: 10M tokens, $0/day), tracked via provider-tagged token usage
events, displayed as a bordered box with a progress bar per provider and a
⚠ marker past the limit.
