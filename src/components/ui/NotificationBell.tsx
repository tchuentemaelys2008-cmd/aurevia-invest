"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { Bell, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Cloche de notifications : quand count > 0, la cloche sonne et le badge
 * rouge clignote jusqu'à ce que les notifications soient lues.
 */
export default function NotificationBell({
  count,
  href = "/notifications",
  size = 15,
  icon: Icon = Bell,
  className,
}: {
  count: number;
  href?: string;
  size?: number;
  icon?: LucideIcon;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const has = count > 0;
  const label = has ? `${count} notification${count > 1 ? "s" : ""}` : "Notifications";

  return (
    <Link
      href={href}
      aria-label={label}
      className={cn("ui-action-button relative w-8 h-8 rounded-lg flex items-center justify-center transition-all", className)}
    >
      <motion.span
        className="flex"
        animate={has && !reduce ? { rotate: [0, -18, 18, -12, 12, 0] } : { rotate: 0 }}
        transition={has && !reduce ? { duration: 0.8, repeat: Infinity, repeatDelay: 1.6 } : { duration: 0 }}
        style={{ transformOrigin: "50% 10%" }}
      >
        <Icon size={size} className={has ? "text-red-400" : ""} />
      </motion.span>
      {has && (
        <motion.span
          className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center shadow-[0_0_10px_rgba(239,68,68,0.8)]"
          animate={reduce ? { opacity: 1 } : { opacity: [1, 0.2, 1], scale: [1, 1.18, 1] }}
          transition={reduce ? { duration: 0 } : { duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
        >
          {count > 9 ? "9+" : count}
        </motion.span>
      )}
    </Link>
  );
}

/** Pastille clignotante réutilisable dans un item de menu (ex : "Notifications 3"). */
export function BlinkingBadge({ count, className }: { count: number; className?: string }) {
  const reduce = useReducedMotion();
  if (count <= 0) return null;
  return (
    <motion.span
      className={cn("ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_10px_rgba(239,68,68,0.7)]", className)}
      animate={reduce ? { opacity: 1 } : { opacity: [1, 0.25, 1], scale: [1, 1.12, 1] }}
      transition={reduce ? { duration: 0 } : { duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
    >
      {count > 99 ? "99+" : count}
    </motion.span>
  );
}
