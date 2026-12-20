"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { adminPageSubtitle, adminPageTitle } from "./admin-styles";

interface AdminPageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

export function AdminPageHeader({ title, subtitle, actions }: AdminPageHeaderProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      data-admin-page-header
      // The title never shrinks under the actions: when the actions (search, filters…) don't fit
      // beside it, they wrap to their own line below the title.
      className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between"
    >
      <div className="min-w-0 max-w-full sm:shrink-0" data-admin-page-title>
        <h1 className={adminPageTitle}>{title}</h1>
        {subtitle && <p className={adminPageSubtitle}>{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2" data-admin-page-actions>{actions}</div>}
    </motion.div>
  );
}
