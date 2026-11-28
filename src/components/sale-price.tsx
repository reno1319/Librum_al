import { formatCatalogPriceAll, formatCatalogPriceLabel } from "@/lib/catalog-price";
import { SALE_TAG_LABEL, SALE_NORMAL_PRICE_LABEL, liveSale, saleEndsLine, type LiveSale, type SaleFields } from "@/lib/book-sale";

// P7 (item 1, design r7): how a sale price looks. "box" = the book
// page's buy box (tag, −%, price, normal price, end day); "compact" =
// cards, cart lines and the phone bar (−%, price, struck normal price).
// The deal red is the mockup's (#a3261c, 6.9:1 on white).
const DEAL = "text-[#a3261c]";

export function SalePriceBox({ sale }: { sale: LiveSale }) {
  return (
    <div className="flex flex-col gap-1.5" data-sale-price="">
      <span className="w-fit rounded-[3px] bg-[#a3261c] px-2 py-[3px] text-[0.78125rem] font-bold text-white">{SALE_TAG_LABEL}</span>
      <p className="flex items-baseline gap-2">
        <span className={`text-2xl leading-none ${DEAL}`}>−{sale.percentOff}%</span>
        <span className="text-[1.75rem] leading-none font-semibold text-foreground">{formatCatalogPriceAll(sale.salePriceAll)}</span>
      </p>
      <p className="text-[0.8125rem] text-muted">
        {SALE_NORMAL_PRICE_LABEL} <s>{formatCatalogPriceAll(sale.normalPriceAll)}</s>
      </p>
      <p className={`text-[0.8125rem] font-semibold ${DEAL}`}>{saleEndsLine(sale.endsOn)}</p>
    </div>
  );
}

export function SalePriceCompact({ sale, stacked = false, percent = true }: { sale: LiveSale; stacked?: boolean; percent?: boolean }) {
  return (
    <span data-sale-price="">
      {percent && <><span className={`font-normal ${DEAL}`}>−{sale.percentOff}%</span>{" "}</>}
      <span>{formatCatalogPriceAll(sale.salePriceAll)}</span>{" "}
      <s className={`text-xs font-normal text-muted ${stacked ? "block" : ""}`}>
        <span className="sr-only">{SALE_NORMAL_PRICE_LABEL} </span>
        {formatCatalogPriceAll(sale.normalPriceAll)}
      </s>
    </span>
  );
}

/** A card's price: the sale ("−25% 299 lekë 399 lekë") or today's label. */
export function CardPrice({ book, stacked = false }: { book: SaleFields; stacked?: boolean }) {
  const sale = liveSale(book);
  return sale ? <SalePriceCompact sale={sale} stacked={stacked} /> : <>{formatCatalogPriceLabel(book.price_all)}</>;
}
