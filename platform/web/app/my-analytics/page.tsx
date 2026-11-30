// The same "My Analytics" page as /learn/analytics, at an address outside
// /learn/. The Android app opens online tests in a web view and closes it as
// soon as the page moves to any /learn/ address (back to its test list), so
// the result page's "My Analytics" button did nothing in the app (1.15 and
// older). Inside the app the button links here instead, which stays open.
export { default } from "../learn/analytics/page";
