import * as React from "react"
import { cn } from "@/lib/utils"

export function DropdownMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  const menuRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  return (
    <div ref={menuRef} className="relative inline-block text-left">
      {React.Children.map(children, (child) => {
        if (React.isValidElement(child)) {
          return React.cloneElement(child as React.ReactElement<{ open?: boolean; setOpen?: (val: boolean) => void }>, {
            open,
            setOpen,
          })
        }
        return child
      })}
    </div>
  )
}

export function DropdownMenuTrigger({ children, className, setOpen, open }: { children: React.ReactNode; className?: string; setOpen?: (val: boolean) => void; open?: boolean }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => setOpen?.(!open)}
    >
      {children}
    </button>
  )
}

export function DropdownMenuContent({ children, className, open }: { children: React.ReactNode; className?: string; align?: string; open?: boolean }) {
  if (!open) return null
  return (
    <div className={cn("absolute right-0 mt-2 w-56 rounded-2xl border border-neutral-800 bg-neutral-900/95 p-1.5 shadow-2xl backdrop-blur-xl z-50 animate-in fade-in zoom-in-95", className)}>
      {children}
    </div>
  )
}

export function DropdownMenuGroup({ children }: { children: React.ReactNode }) {
  return <div className="py-1">{children}</div>
}

export function DropdownMenuItem({ children, className, onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={cn("flex cursor-pointer select-none items-center rounded-xl px-3 py-2 text-xs font-medium text-neutral-300 hover:bg-neutral-800 hover:text-neutral-100 transition-colors", className)}
    >
      {children}
    </div>
  )
}

export function DropdownMenuLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("px-3 py-2 text-xs font-semibold text-neutral-400", className)}>{children}</div>
}

export function DropdownMenuSeparator() {
  return <div className="my-1 h-px bg-neutral-800" />
}
