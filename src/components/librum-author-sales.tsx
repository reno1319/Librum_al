import { formatTransactionMinorUnits } from "@/lib/transaction-money";
import type { LibrumAuthorSalesTotals } from "@/lib/librum-authors";

// PUB build 2 (b2q5 b): what an author under contract earns, per book
// and in total: copies sold, free copies, money from sales and their
// share. The same numbers on the author's private page (Albanian) and on
// the author's Admin page (English). Paid and still owed come with
// payouts (build 3).

type Labels = {
  copiesSold: string;
  freeCopies: string;
  sales: string;
  share: string;
  book: string;
  total: string;
  none: string;
  noBooks: string;
};

export const LIBRUM_AUTHOR_SALES_LABELS_SQ: Labels = {
  copiesSold: "Kopje të shitura",
  freeCopies: "Shkarkime falas",
  sales: "Të ardhurat nga shitjet",
  share: "Pjesa juaj",
  book: "Libri",
  total: "Gjithsej",
  none: "0 lekë",
  noBooks: "Ende nuk ka libra tuajt në Librum.",
};

export const LIBRUM_AUTHOR_SALES_LABELS_EN: Labels = {
  copiesSold: "Copies sold",
  freeCopies: "Free downloads",
  sales: "Money from sales",
  share: "Author’s share",
  book: "Book",
  total: "Total",
  none: "0 lekë",
  noBooks: "No books under this author’s names yet.",
};

function Money({ list, none }: { list: { currency: "ALL" | "USD"; amountMinor: number }[]; none: string }) {
  if (list.length === 0) return <>{none}</>;
  return (
    <>
      {list.map((entry) => (
        <span key={entry.currency} className="block">
          {formatTransactionMinorUnits(entry.amountMinor, entry.currency)}
        </span>
      ))}
    </>
  );
}

export function LibrumAuthorSales({ totals, labels }: { totals: LibrumAuthorSalesTotals; labels: Labels }) {
  const tiles = [
    { label: labels.copiesSold, value: <>{totals.copiesSold}</> },
    { label: labels.freeCopies, value: <>{totals.freeCopies}</> },
    { label: labels.sales, value: <Money list={totals.sales} none={labels.none} /> },
    { label: labels.share, value: <Money list={totals.share} none={labels.none} />, strong: true },
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className={`rounded-card border p-4 ${tile.strong ? "border-primary/40 bg-[#e3efe6]" : "border-border bg-surface"}`}
          >
            <dt className="text-sm text-muted">{tile.label}</dt>
            <dd className="mt-1 font-serif text-2xl font-bold text-primary">{tile.value}</dd>
          </div>
        ))}
      </dl>
      {totals.books.length === 0 ? (
        <p className="text-sm text-muted">{labels.noBooks}</p>
      ) : (
        <>
        <ul className="flex flex-col rounded-card border border-border bg-surface md:hidden">
          {totals.books.map((book) => (
            <li key={book.bookId} className="border-t border-border px-4 py-3 first:border-t-0">
              <p className="font-semibold break-words text-primary">{book.title}</p>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted">{labels.copiesSold}</dt>
                <dd className="text-right">{book.copiesSold}</dd>
                <dt className="text-muted">{labels.freeCopies}</dt>
                <dd className="text-right">{book.freeCopies}</dd>
                <dt className="text-muted">{labels.sales}</dt>
                <dd className="text-right">
                  <Money list={book.sales} none={labels.none} />
                </dd>
                <dt className="text-muted">{labels.share}</dt>
                <dd className="text-right font-semibold">
                  <Money list={book.share} none={labels.none} />
                </dd>
              </dl>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto rounded-card border border-border bg-surface md:block">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  {labels.book}
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  {labels.copiesSold}
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  {labels.freeCopies}
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  {labels.sales}
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  {labels.share}
                </th>
              </tr>
            </thead>
            <tbody>
              {totals.books.map((book) => (
                <tr key={book.bookId} className="border-t border-border first:border-t-0">
                  <th scope="row" className="px-4 py-3 font-semibold break-words text-primary">
                    {book.title}
                  </th>
                  <td className="px-4 py-3 text-right">{book.copiesSold}</td>
                  <td className="px-4 py-3 text-right">{book.freeCopies}</td>
                  <td className="px-4 py-3 text-right">
                    <Money list={book.sales} none={labels.none} />
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    <Money list={book.share} none={labels.none} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-border font-semibold">
              <tr>
                <th scope="row" className="px-4 py-3">
                  {labels.total}
                </th>
                <td className="px-4 py-3 text-right">{totals.copiesSold}</td>
                <td className="px-4 py-3 text-right">{totals.freeCopies}</td>
                <td className="px-4 py-3 text-right">
                  <Money list={totals.sales} none={labels.none} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Money list={totals.share} none={labels.none} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
