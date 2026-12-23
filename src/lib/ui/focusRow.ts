/** Focuses the control of the row at `index`, or of the last one. An empty list takes the focus itself. */
export function focusRow(list: HTMLElement, index: number, control = 'button, a[href]') {
  const row = list.children[Math.min(index, list.children.length - 1)];
  (row?.querySelector<HTMLElement>(control) ?? list).focus();
}
