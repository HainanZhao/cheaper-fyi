"use client";

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ComponentProps, type RefObject } from "react";
import { createPortal } from "react-dom";
import ItemSkeleton, { type ItemPreview } from "./ItemSkeleton";

type Props = Pick<ComponentProps<typeof Link>,
  "children" | "className" | "id" | "role" | "aria-selected" | "tabIndex" | "onMouseEnter" | "prefetch"
> & { href: string; itemName: string; preview?: ItemPreview };

// loading.tsx may arrive with the route response. Use the link's navigation
// state for the gap before then, without replacing the list or its scroll position.
function PendingItem({ name, anchor, preview }: { name: string; preview?: ItemPreview; anchor: RefObject<HTMLAnchorElement | null> }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  const photo = anchor.current?.querySelector("img");
  return createPortal(
    <div className="item-pending" onClick={event => event.stopPropagation()}
      style={{ paddingTop: document.querySelector(".mast")?.getBoundingClientRect().height }}>
      <div className="wrap">
        <ItemSkeleton name={name} preview={preview} image={photo?.naturalWidth ? photo.currentSrc : undefined} />
      </div>
    </div>,
    document.body,
  );
}

export default function ItemLink({ href, itemName, preview, children, prefetch = false, ...props }: Props) {
  const router = useRouter();
  const anchor = useRef<HTMLAnchorElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, [href]);

  // Avoid prefetching every card in a long grid or during a touch scroll.
  function warm() {
    cancel();
    if (!prefetch && href.startsWith("/item/") &&
        !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) {
      timer.current = setTimeout(() => router.prefetch(href), 80);
    }
  }

  return (
    <Link {...props} ref={anchor} href={href} prefetch={prefetch} data-item-link=""
      onPointerEnter={event => { if (event.pointerType === "mouse") warm(); }}
      onPointerLeave={cancel} onFocus={warm} onBlur={cancel} onClick={cancel}>
      {children}
      <PendingItem name={itemName} anchor={anchor} preview={preview} />
    </Link>
  );
}
