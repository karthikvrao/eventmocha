import * as React from "react"
import { cn } from "@/lib/utils"

export function TooltipProvider({ children }: { children: React.ReactNode; delay?: number }) {
  return <>{children}</>
}

export function Tooltip({ children }: { children: React.ReactNode }) {
  return <div className="relative group/tooltip inline-flex">{children}</div>
}

export function TooltipTrigger({ children, asChild, className, onClick }: { children: React.ReactNode; asChild?: boolean; className?: string; onClick?: () => void }) {
  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(children as React.ReactElement<{ className?: string; onClick?: () => void }>, {
      className: cn((children.props as any).className, className),
      onClick: onClick || (children.props as any).onClick
    })
  }
  return (
    <div onClick={onClick} className={className}>
      {children}
    </div>
  )
}

export function TooltipContent({ 
  children, 
  className,
  side = "top"
}: { 
  children: React.ReactNode
  className?: string
  side?: "top" | "bottom" | "left" | "right"
  positionerClassName?: string
}) {
  const sideClasses = {
    top: "bottom-full left-1/2 -translate-x-1/2 mb-2",
    bottom: "top-full left-1/2 -translate-x-1/2 mt-2",
    left: "right-full top-1/2 -translate-y-1/2 mr-2",
    right: "left-full top-1/2 -translate-y-1/2 ml-2"
  }

  return (
    <div
      className={cn(
        "pointer-events-none absolute z-50 rounded-lg bg-neutral-900 border border-neutral-800 px-2.5 py-1 text-xs text-neutral-200 shadow-xl opacity-0 group-hover/tooltip:opacity-100 transition-opacity duration-150 whitespace-nowrap",
        sideClasses[side],
        className
      )}
    >
      {children}
    </div>
  )
}
