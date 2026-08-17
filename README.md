# Portable stories break React `onChange` when the test uses `@testing-library/user-event`

Calling `run()` or `load()` on a portable story permanently breaks controlled React inputs
for the rest of the test file, if the test drives the UI with `userEvent` imported from
`@testing-library/user-event`. React's `onChange` handler is never invoked, so component
state never updates.

That is the pattern shown in
[Stories in unit tests](https://storybook.js.org/docs/writing-tests/integrations/stories-in-unit-tests),
which imports `userEvent` from `@testing-library/user-event` and calls `await Story.run()`.

## Reproduce

```
pnpm install
pnpm test
```

`repro.test.tsx` fails:

```
AssertionError: expected 'abc' to be 'ABC'
```

Uncomment the `storybook/test` import at the top of the file (and comment out the
`@testing-library/user-event` one) and the same test passes. That import is the only
difference.

## Expected vs actual

The story is a controlled input whose `onChange` upper-cases the typed text:

```tsx
const UpperCaseInput = () => {
  const [value, setValue] = useState("");
  return <input value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} />;
};
```

Expected: typing `abc` gives `input.value === "ABC"`.
Actual: `input.value === "abc"`. The keystrokes reach the DOM, but React never sees a change
event, so state is still `""`.

A _pass-through_ controlled input (`onChange={(e) => setValue(e.target.value)}`) appears to
work — `input.value` is `"abc"` either way. The transform is only there to make the missing
`onChange` observable, which is also why this failure mode is easy to miss.

## Versions

storybook 10.5.3, @storybook/react-vite 10.5.3, @testing-library/user-event 14.6.4,
vitest 4.1.10, vite 8.2.1, react 19.2.8, jsdom 30.0.1, node 22.22.3.

## What appears to be happening

Three things combine. Filing this rather than a PR because where to cut it is a maintainer
call.

1. `storybook/test` **bundles** `@testing-library/user-event` rather than importing it, even
   though it is declared in `code/core/package.json` `dependencies` (`^14.6.1`). The
   published `dist/test/index.js` contains user-event's internals (`prepareDocument`,
   `setUISelection`, …) inline and imports nothing from it. Any project that also imports
   `@testing-library/user-event` therefore has two live copies.

2. user-event keys its global document state on **module-scoped `Symbol()` values** —
   `UIValue`, `UISelection`, `InitialValue` (`document/UI.js`), `TrackChanges`
   (`trackValue.js`), `Interceptor` (`interceptor.js`), `isPrepared`
   (`prepareDocument.js`). With two copies there are two sets of symbols, so both of
   `prepareDocument`'s dedupe guards fail open: the `document[isPrepared]` check misses, and
   so does `prepareInterceptor`'s `prototypeDescriptor[target][Interceptor]` check.

3. The core `test` preview addon's `enhanceContext` loader calls
   `uninstrumentedUserEvent.setup()` on **every** story load
   (`code/core/src/test/preview.ts`), guarded only by `navigator.clipboard` being present —
   which the test's own `userEvent.setup()` has already arranged. It runs whether or not the
   story ever reads `context.userEvent`.

So `run()`/`load()` has the second copy prepare a document the first copy already prepared,
stacking a second own-property `value` setter onto each input. From there: copy A's
`setUIValue` assigns `new String(v)` tagged with **A's** `UIValue` symbol; that assignment
hits **B's** outer interceptor; `isUIValue(v)` is false under B's symbol, so B runs
`sanitizeValue` → `String(v)` and forwards a plain primitive inward, stripping the tag.
Copy A then also sees a non-UI value. `applyNative` is false at both levels, so the
native-setter path that exists specifically to bypass React's value tracker never runs, and
`trackOrSetValue` → `setUIValueClean` clears the bookkeeping. React's `_valueTracker`
concludes nothing changed and `ChangeEventPlugin` suppresses the synthetic event.

Consistent with that, only typing is affected — clicks, uploads and queries are fine.

## Workarounds for users

Either is enough on its own:

- Import `userEvent` from `storybook/test` instead of `@testing-library/user-event`.
- Avoid `load()`/`run()` and render the composed story directly.
