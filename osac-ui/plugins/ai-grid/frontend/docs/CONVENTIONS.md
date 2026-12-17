# Console conventions

How every page of this plugin looks and behaves, so a new page reads like the others. These
conventions are distilled from the upstream console's guide
(ai-grid-cloud/ai-grid-provider-console, `frontend/AGENTS.md`) — the authoritative version lives
there; this file keeps the portable subset in reach for work on this port. It follows
PatternFly 6's components and documented patterns: use them before writing CSS, and check
[PatternFly's empty state](https://www.patternfly.org/components/empty-state/design-guidelines),
[table](https://www.patternfly.org/components/table/design-guidelines) and
[content](https://www.patternfly.org/content-design/overview) guidelines when in doubt.

## A page

A page is a `PageHeader` and one filled `PageSection`, through `PageStateSection`
(`src/components/states/`), which picks what the section shows:

- the header: the breadcrumb, the h1, the object's compact status beside it, then its actions (an
  external link first, then the `Actions` menu, `SimpleMenuActions` with `toggleLabel`);
- the spinner (`PageLoading`) while the first load is out: under a list page's static header, or
  alone on a page for one object (a details, edit or wizard page that loads one, which passes
  `notFound`). Such a page builds no title or breadcrumb from the URL's id: its header appears with
  the object, so it never shows the id first and the name a moment later. If the first load fails,
  the header names the list;
- the failed load's state when nothing has shown yet (`LoadError`, below), without the status and
  actions, which need the object;
- the content, with a `StaleDataAlert` above it while a reload has failed.

Never write a page-level `EmptyState` or `Alert` for these by hand: use the components below.

Spacing between siblings comes from PatternFly's layouts (`Stack` or `Flex` with a gutter), not
margin or padding utilities; where a utility is the only way, it carries a one-line reason. The
breadcrumb goes to `PageHeader`, which puts it in PatternFly's `PageBreadcrumb` section. A vertical
`Flex` also sets `flexWrap={{ default: 'nowrap' }}`: `Flex` wraps by default, and in a container of
limited height (a wizard step) its column wraps into side-by-side columns. A page whose content is
a `Wizard` passes `isWizard` to `PageStateSection` (or uses `PageSection type="wizard"`), so the
wizard fills the page, its footer stays in view and only the step scrolls; content in a step is
spaced by a `Stack` or a `Form`.

## States

All in `src/components/states/`; `LoadError` (`src/components/LoadError.tsx`) picks the right one
for a failed load.

| State                                                     | Component                                          | Looks like                                                                                                                              |
| --------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Loading                                                   | `PageLoading`                                      | a spinner in the middle of the section, under a list's header; alone on an object's page                                                |
| Load failed, nothing to show                              | `ErrorState`                                       | large empty state, red exclamation (`status="danger"`), h2 "Unable to load &lt;object&gt;" (singular on a page for one object), the server's message, primary Retry |
| 404 on a page for one object                              | `NotFoundState`                                    | large, path-missing icon, "&lt;Object&gt; not found", "Go to &lt;List&gt;"; the header shows the list's name, not the id                  |
| 501 (the backend lacks the RPC)                           | `NotAvailableState`                                | large, grey wrench, no Retry                                                                                                            |
| Feature not set up for this console                       | `NotAvailableState` with a body                    | large, grey wrench, no Retry; the body says what is missing and who sets it up (Monitoring without Perses)                               |
| 401                                                       | `SessionEnded`, once for the console               | `LoadError` shows nothing                                                                                                               |
| No access                                                 | `FullPageState`                                    | large, lock icon; `inPage` under a page's header (a 403)                                                                                |
| Data still shown, reload failed                           | `StaleDataAlert`                                   | warning inline alert under the header, "Showing the last loaded &lt;objects&gt;", the server's message, Retry; `isCompact` where the page's own content is the point |
| Data beside the page's own failed to load, none shown yet | `LoadFailedAlert`                                  | warning inline alert, "Unable to load &lt;objects&gt;", what the page shows without it, the server's message, Retry                      |
| Empty list                                                | `EmptyListState`                                   | large, grey plus-circle (cubes for a list nobody creates here, such as Clusters), "No &lt;objects&gt;", the create button for a user who may create |
| Empty section                                             | `SectionEmptyState`                                | extra small, no icon                                                                                                                    |
| Filter matches nothing                                    | `TableEmptyRow` (`NoResultsState` outside a table) | "No results found", Clear all filters; only for a filter, never for a table with no rows                                                 |

`LoadError` takes `onRetry` always: every failure that can pass offers Retry.

## Lists

- `PaginatedTable`, its toolbar holding the filter, the create button, then refresh.
- The search box is `ToolbarSearch`, its placeholder "Filter by &lt;fields&gt;", its name "Filter
  &lt;objects&gt;". A list that filters by more than one attribute uses PatternFly's attribute
  search (the Subscriptions toolbar). Every toolbar field (a search box, a filter's select) is as
  wide as `ToolbarSearch`'s: `widths={TOOLBAR_FIELD_WIDTHS}` (`src/components/toolbarField.ts`) on
  its `ToolbarItem` or `ToolbarFilter`.
- Every column sortable.
- The row menu is `SimpleMenuActions`, last, for users who may write only: View details, Edit, a
  divider, Delete.
- "—" (`EMPTY_VALUE`) for a missing value; numbers left-aligned like every other column,
  PatternFly's default, with no class of their own.

## Status

- `StatusLabel` only, compact in tables and page headers. The word and its colour come from
  `utilities/status.tsx`; one word per state ("Active" for a subscription and its policy alike).
- A status label is an outline label with its reason in a tooltip, and opens nothing, except where
  the upstream console's design (jgiardino/ai-grid-provider-console@a4e6090) opens a dialog.
- `RelativeTime` everywhere ("3 days ago", the full date in its tooltip), on details pages too.

## Forms and actions

- Field errors show after the field is touched; the server's field errors map to their fields.
- A failed save is an inline danger alert, "Unable to &lt;verb&gt; &lt;object&gt;".
- Buttons: primary (or danger), then Cancel as a link. A button blocked by something its own form
  doesn't say as a field error is aria-disabled with the reason in its tooltip. In a form's
  `ActionGroup`, give the `Tooltip` the button by `triggerRef`: a tooltip wrapped around it adds an
  element that breaks the group's layout.
- A big create is a `Wizard` with `ConsoleWizardFooter`; a small one a `Form` with an `ActionGroup`.
- Every delete asks for the object's name typed in (`DeleteModal`).
- After an action succeeds, a success toast: navigate with `state: { notice }` (`NoticeToast`). An
  organization's save or delete, and a cluster's Add, Remove or Edit, notify the center instead
  (`useNotifications().notify`, `useBackgroundWrites().followWrite`), naming the object, so it is
  in the drawer with the others.
- A write to the backend's Git catalog (Models, Subscriptions) goes through `submitWrite`
  (`src/notifications`): the form waits briefly, then leaves as on success, without a notice of its
  own; the notification center says how the write ended.
- Toasts: one look for every toast, PatternFly's toast alert group (`NotificationToasts`). Never
  render an `AlertGroup isToast` of a page's own.
- Write actions show only for a user who may write (`isProviderAdmin`); when `/user` fails, the
  console says so above every page rather than quietly hiding them.

## Wording

The console is for provider admins: people who run the hub and its clusters, but who did not write
the console. Write so that someone new to the AI grid can act on every message. The words follow
PatternFly's content design guides, with odh-dashboard as the reference product.

1. **Sentence case for everything**: page titles, nav items, tabs, buttons, menu items, column
   headers and modal titles. Proper nouns keep their capitals: OpenShift, OpenShift AI, Git, MaaS,
   KServe, OIDC, Perses, NVIDIA. "AI grid" keeps the capitals of AI only, in titles and labels too.
2. **No end punctuation in titles, headings, buttons, labels, tabs, column headers or toasts.** The
   one exception is the "?" of a confirmation modal. Body text, helper text, tooltips and field
   errors that are full sentences end with a period; fragments don't.
3. **Professional and plain, not chatty.** Leave out "Oops", "Something went wrong", "ran into a
   problem", "Are you sure", "please", and filler "yet" or "now".
4. **One term per concept**:
   - _cluster_, not managed cluster or ManagedCluster; _AI grid cluster_ for a Grid member;
   - _organization_, never tenant; the people who use a subscription are _users_ in its _groups_;
   - _model_, not model deployment; _cluster_ for where a model is deployed, never _location_ or
     _site_;
   - the roles _Ingress_, _Inference_ and _Ingress and inference_ (the value stays `combined`);
   - _hub_ (lowercase), _provider admin_, and _your hub administrator_ for whoever grants access;
   - _AI grid_, never "the grid", "grid" or "fleet".
5. **A help icon, not a longer label.** Wherever a term could confuse an admin (a role, a count, a
   status), put its explanation in a help popover (`HelpPopover`, or a `FormGroup`'s `labelHelp`)
   beside it.
6. **Verbs**: _Create_ a new object, with _Delete_ as its opposite. _Add_ and _Remove_ put an
   existing thing into or out of a container ("Add to AI grid", "Add models"). _Deploy_ is for
   models only. _Edit_, never Change or Modify, in action labels. _Select_, never Choose. _Log in_
   and _Log out_, never sign in or out. _View details_ in row menus.
7. **Error titles are "Unable to &lt;verb&gt; &lt;object&gt;"**: "Unable to load clusters", "Unable
   to delete organization". Never "Error loading", "Failed to" or "Something went wrong".
8. **Empty lists are titled "No &lt;objects&gt;"**, with a body that starts with the goal.
9. **A filter that matches nothing** shows "No results found", "Adjust your filters and try again."
   and Clear all filters, on every list.
10. **No access** is titled "No access", with the body "You don't have permission to view
    &lt;objects&gt;. To request permission, contact your hub administrator." and nothing after it.
11. **Not found** is "&lt;Object&gt; not found", one sentence, then "Go to &lt;list&gt;".
12. **Success toasts are "&lt;Object&gt; &lt;past participle&gt;"**: "Organization acme-robotics
    created". No "successfully" and no period.
13. **Confirmation modals** follow one pattern: the title is "&lt;Verb&gt; &lt;object&gt;?"; the
    danger button repeats the verb, and Cancel is a link; the body states the consequence in three
    lines or fewer, with no "Are you sure"; a delete asks for "Type &lt;name&gt; to confirm
    deletion:".
14. **Helper text says what to enter or what constraint applies.** It doesn't repeat the label or
    explain what the field is. Write examples as "For example, us-east."
15. **Field errors are one imperative sentence that ends with a period and says how to fix the
    input**: "Enter a number from 1 to 99.", "Select at least one cluster.". The one fragment is
    "Required", with no period.
16. **No internal jargon.** Don't write label keys, Kubernetes kinds, "controller", "pods",
    "KEDA", "git mode" or "Thanos". Name what the admin sees or acts on. Keep the names an admin
    types or selects: vLLM, MIG, OIDC, JWKS, Secret, `hf://`.
17. **Tooltips are short and add something the label doesn't.** A status tooltip gives the reason,
    and a full sentence ends with a period.
18. **Use the Oxford comma, American spelling ("color"), and thousands separators (1,000,000).**
19. **Keep button labels the same while an action runs**: use `isLoading`, not "Saving..." or
    "Creating...". Loading labels are "Loading &lt;objects&gt;", with no ellipsis.
20. **A feature the backend lacks gets one sentence everywhere**: "&lt;Feature&gt; is not available
    on this AI grid backend."

## Tests

Query by role and accessible name; no timeouts or sleeps. A shared state is tested once in
`src/__tests__/shared-ui.test.tsx`; a page's tests check that it uses it (its title and Retry).
Form validation messages live in `src/validation` (see its README).
