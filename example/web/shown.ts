/** How the page shows a value: long ones short, with the whole of it a click away. */

const find = <E extends Element>(selector: string, from: ParentNode): E => from.querySelector(selector) as E;

/** `mn_addr_preprod1` stays, then four characters of each end. Bech32m has no `1` after its separator. */
export const shortAddress = (address: string): string => {
  const start = address.lastIndexOf('1') + 1;
  return `${address.slice(0, start + 4)}....${address.slice(-4)}`;
};
export const shortHex = (hex: string): string => (hex.length <= 11 ? hex : `${hex.slice(0, 4)}...${hex.slice(-4)}`);

/** A value shown short that copies whole; `what` names it to a screen reader. */
export const chip = (value: string, what: string, short = shortHex(value)): HTMLElement => {
  const button = find<HTMLTemplateElement>('#chip', document).content.firstElementChild?.cloneNode(true) as HTMLElement;
  find('code', button).textContent = short;
  button.dataset['value'] = value;
  button.title = value;
  button.setAttribute('aria-label', `Copy ${what} ${short}`);
  return button;
};

/** One listener for every chip, those to come too. */
export const copyOnClick = (): void =>
  document.addEventListener('click', ({ target }) => {
    const button = (target as Element).closest<HTMLElement>('.chip');
    const value = button?.dataset['value'];
    if (button === null || value === undefined) return;
    navigator.clipboard.writeText(value).then(
      () => {
        button.dataset['copied'] = '';
        find('#said', document).textContent = 'Copied';
        setTimeout(() => {
          delete button.dataset['copied'];
          find('#said', document).textContent = '';
        }, 1_500);
      },
      // A browser that refuses the clipboard: the whole value, to be selected by hand.
      () => {
        find('code', button).textContent = value;
        button.classList.add('whole');
      },
    );
  });

/** A text whose long hex runs are chips. */
export const withChips = (text: string, what: string): readonly (string | Node)[] =>
  text.split(/([0-9a-f]{40,})/).map((piece, at) => (at % 2 === 0 ? piece : chip(piece, what)));

export type Cell = string | number | { readonly copy: string; readonly what: string } | { readonly text: string; readonly note?: string; readonly badge?: true };

const contentOf = (cell: Cell): readonly (string | Node)[] => {
  if (typeof cell !== 'object') return [String(cell)];
  if ('copy' in cell) return [chip(cell.copy, cell.what)];
  const text = Object.assign(document.createElement(cell.badge === true ? 'span' : 'strong'), { textContent: cell.text, className: cell.badge === true ? 'badge' : '' });
  return cell.note === undefined ? [text] : [text, Object.assign(document.createElement('small'), { textContent: cell.note })];
};

/** Brings a table to these lines and touches only the cells that changed, so a chip keeps its focus and its "copied". */
export const showRows = (body: HTMLTableSectionElement, lines: readonly (readonly Cell[])[], numbers: readonly number[] = []): void => {
  while (body.rows.length > lines.length) body.deleteRow(-1);
  lines.forEach((cells, at) => {
    const line = body.rows[at] ?? body.insertRow();
    cells.forEach((cell, column) => {
      const place = line.cells[column] ?? line.insertCell();
      const now = JSON.stringify(cell);
      if (place.dataset['shown'] === now) return;
      place.dataset['shown'] = now;
      place.className = numbers.includes(column) ? 'number' : '';
      place.replaceChildren(...contentOf(cell));
    });
  });
};
