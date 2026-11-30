import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DataTable, type DataTableColumn } from './components/data-table';

afterEach(cleanup);

interface Row {
  readonly id: string;
  readonly reference: string;
  readonly applicant: string;
}

const ROWS: readonly Row[] = [
  { id: '1', reference: 'WB-2026-000123', applicant: 'Paolo Tan' },
  { id: '2', reference: 'WB-2026-000124', applicant: 'Rina Aquino' },
];

const COLUMNS: readonly DataTableColumn<Row>[] = [
  { key: 'reference', label: 'Reference', reference: true, render: (row) => <a href={`/cases/${row.id}`} className="min-h-touch">{row.reference}</a> },
  { key: 'applicant', label: 'Applicant', render: (row) => row.applicant },
];

function table() {
  return render(<DataTable columns={COLUMNS} rows={ROWS} caption="Cases, newest first" rowKey={(row) => row.id} />);
}

describe('DataTable', () => {
  it('renders a table named by its caption with a column header per column', () => {
    table();

    const grid = screen.getByRole('table', { name: 'Cases, newest first', hidden: true });
    expect(within(grid).getAllByRole('columnheader', { hidden: true }).map((th) => th.textContent)).toEqual(['Reference', 'Applicant']);
    expect(within(grid).getAllByRole('row', { hidden: true })).toHaveLength(ROWS.length + 1);
  });

  it('renders a card list with the same name and one item per row', () => {
    table();

    const list = screen.getByRole('list', { name: 'Cases, newest first', hidden: true });
    expect(within(list).getAllByRole('listitem', { hidden: true })).toHaveLength(ROWS.length);
    expect(within(list).getByText('Rina Aquino')).toBeInTheDocument();
  });

  it('Cards below 1024 px, table from 1024 px: neither layout switches at 768 px', () => {
    const { container } = render(
      <DataTable columns={COLUMNS} rows={ROWS} caption="Cases" rowKey={(row) => row.id} />,
    );

    const table = screen.getByRole('table', { hidden: true });
    const list = screen.getByRole('list', { hidden: true });

    expect(table).toHaveClass('hidden', 'lg:table');
    expect(list).toHaveClass('lg:hidden');
    expect(table.className).not.toMatch(/\bmd:/);
    expect(list.className).not.toMatch(/\bmd:/);
    expect(container.innerHTML).not.toMatch(/\bmd:(table|hidden)/);
  });

  it('shows the table from 1024 px and the cards below it', () => {
    table();

    expect(screen.getByRole('table', { hidden: true })).toHaveClass('hidden', 'lg:table');
    expect(screen.getByRole('list', { hidden: true })).toHaveClass('lg:hidden');
  });

  it('keeps the case reference whole, in mono, in the table and the card', () => {
    table();

    for (const link of screen.getAllByRole('link', { name: 'WB-2026-000123', hidden: true })) {
      expect(link.parentElement).toHaveClass('whitespace-nowrap', 'font-mono');
    }
  });

  it('gives the reference link in the card a 44 px tap height', () => {
    table();

    const list = screen.getByRole('list', { hidden: true });
    const link = within(list).getAllByRole('link', { hidden: true })[0]!;
    expect(link).toHaveClass('min-h-touch');
    expect(link.parentElement).toHaveClass('min-h-touch');
  });

  it('lets a caller draw its own card', () => {
    render(<DataTable columns={COLUMNS} rows={ROWS} caption="Cases" rowKey={(row) => row.id} renderCard={(row) => <p>Card for {row.applicant}</p>} />);

    expect(screen.getByText('Card for Paolo Tan')).toBeInTheDocument();
  });
});

describe('DataTable: narrow desktop layout', () => {
  it('floors a column width with its minWidth, pads cells 3 until xl and keeps overflow hidden', () => {
    const { container } = render(
      <DataTable
        columns={[
          { key: 'ref', label: 'Reference', reference: true, width: '13%', minWidth: '7.5rem', render: (row: { id: string }) => row.id },
          { key: 'other', label: 'Other', width: '20%', render: (row: { id: string }) => row.id },
        ]}
        rows={[{ id: 'APP-1024' }]}
        caption="Cases"
        rowKey={(row) => row.id}
      />,
    );
    const headers = container.querySelectorAll('th');

    expect(headers[0]?.getAttribute('style')).toMatch(/max\(13%, (7\.5rem|120px)\)/);
    expect(headers[1]).toHaveStyle({ width: '20%' });
    expect(headers[0]).toHaveClass('px-3', 'xl:px-5');
    expect(container.querySelector('td')).toHaveClass('px-3', 'xl:px-5');
    expect(container.querySelector('table')?.parentElement).toHaveClass('overflow-hidden');
  });
});

describe('DataTable: auto layout', () => {
  it('lets columns size by content, wraps long text and keeps compact columns to their content', () => {
    const { container } = render(
      <DataTable
        columns={[
          { key: 'ref', label: 'Reference', reference: true, render: (row: { id: string }) => row.id },
          { key: 'status', label: 'Status', compact: true, render: (row: { id: string }) => row.id },
          { key: 'reason', label: 'Reason', render: (row: { id: string }) => row.id },
        ]}
        rows={[{ id: 'APP-1024' }]}
        caption="Cases"
        rowKey={(row) => row.id}
      />,
    );
    const table = container.querySelector('table');
    const headers = container.querySelectorAll('th');
    const cells = container.querySelectorAll('td');

    expect(table).toHaveClass('w-full', 'hidden', 'lg:table');
    expect(table).not.toHaveClass('table-fixed');
    expect(headers[0]).not.toHaveAttribute('style');
    expect(headers[1]).toHaveClass('w-px', 'whitespace-nowrap');
    expect(cells[1]).toHaveClass('w-px', 'whitespace-nowrap');
    expect(cells[0]).toHaveClass('whitespace-nowrap');
    expect(cells[2]).not.toHaveClass('whitespace-nowrap');
  });
});
