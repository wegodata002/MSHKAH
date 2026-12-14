"use client";

import { useRef } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { SECTION_ICONS, type SectionIconKey } from "@/lib/icons/section-icons";
import { ProductCard } from "./product-card";
import type { Product } from "@/types";

interface ProductCarouselProps {
  iconKey: SectionIconKey;
  title?: string;
  titleKey?: string;
  subtitle?: string;
  subtitleKey?: string;
  products: Product[];
  onProductClick: (product: Product) => void;
}

export function ProductCarousel({
  iconKey,
  title,
  titleKey,
  subtitle,
  subtitleKey,
  products,
  onProductClick,
}: ProductCarouselProps) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const Icon = SECTION_ICONS[iconKey];
  const displayTitle = titleKey ? t(titleKey) : (title ?? "");
  const displaySubtitle = subtitleKey ? t(subtitleKey) : subtitle;

  if (products.length === 0) return null;

  const scroll = (dir: "left" | "right") => {
    scrollRef.current?.scrollBy({ left: dir === "left" ? -300 : 300, behavior: "smooth" });
  };

  return (
    <section className="py-8">
      <div className="mb-5 flex items-end justify-between gap-4 px-4 md:px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-turquoise/10 text-turquoise">
            <Icon className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <div>
            <h2 className="heading-section">{displayTitle}</h2>
            {displaySubtitle && <p className="mt-1 text-sm text-coffee/55">{displaySubtitle}</p>}
          </div>
        </div>
        <div className="hidden shrink-0 gap-2 md:flex">
          <button
            type="button"
            onClick={() => scroll("left")}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-beige-dark/25 bg-warm-white shadow-soft transition-all hover:scale-105 hover:shadow-elevated"
            aria-label={t("common.scrollLeft")}
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => scroll("right")}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-beige-dark/25 bg-warm-white shadow-soft transition-all hover:scale-105 hover:shadow-elevated"
            aria-label={t("common.scrollRight")}
          >
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="hide-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 md:gap-5 md:px-6"
      >
        {products.map((product, index) => (
          <motion.div
            key={product.id}
            initial={{ opacity: 0, x: 24 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ delay: index * 0.03 }}
            className="w-[240px] shrink-0 snap-start md:w-[280px]"
          >
            <ProductCard product={product} index={index} onClick={() => onProductClick(product)} />
          </motion.div>
        ))}
      </div>
    </section>
  );
}
