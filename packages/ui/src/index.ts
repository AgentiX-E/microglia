/**
 * `@agentix-e/microglia-ui` — the headless presentation half.
 *
 * Four pieces, and each one is useful without the other three:
 *
 *  * `catalog` — what a screen may contain, and what each part needs;
 *  * `openui`  — the line language a report is written in, compiled and resolved;
 *  * `render`  — two renderers over one tree, which is how "the text and the state draw the same screen"
 *                becomes a test rather than a promise;
 *  * `agui`    — the decoder for the event stream, and the two functions a human-approval round trip needs.
 *
 * Nothing here touches the DOM, a framework or a stylesheet. A host renders the tree however it likes; this
 * package's job ends at "here is a tree, here is what is wrong with it, and here is the fingerprint of what
 * the human approved".
 *
 *   import { reportLines, renderLines, CATALOG } from '@agentix-e/microglia-ui';
 *   import { decodeAgUi } from '@agentix-e/microglia-ui/agui';
 */
export {
  BADGE_VERDICTS,
  CATALOG,
  bindProps,
  describeProblem,
  isBadgeVerdict,
  negotiate,
  specOf,
  typeNameOf,
  type BadgeVerdict,
  type Catalog,
  type ComponentSpec,
  type Negotiation,
  type PropKind,
  type PropProblem,
} from './catalog.js';
export {
  compileOpenUi,
  describeResolveFailure,
  parseOpenUi,
  resolveOpenUi,
  type LineFailure,
  type NamedNode,
  type ResolveFailure,
  type Resolved,
  type Statement,
  type UiNode,
} from './openui.js';
export {
  bundledNodes,
  renderLines,
  reportLines,
  round4,
  sameTree,
  toJson,
  type CustomRender,
  type ReportFacts,
} from './render.js';
export {
  AGUI_EVENT_TYPES,
  actionResponseFor,
  decodeAgUi,
  interruptOf,
  isAgUiEventType,
  streamDigest,
  verifyActionResponse,
  type AgUiEvent,
  type AgUiEventType,
  type Decoded,
  type Interrupt,
  type JsonPatch,
  type ResponseVerdict,
} from './agui.js';
