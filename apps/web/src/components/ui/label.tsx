import * as React from "react"
import { cn } from "@/lib/utils"

export interface LabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {}

export const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, ...props }, ref) => {
    return (
      <label
        ref={ref}
        className={cn(
          "text-xs font-semibold text-neutral-300 leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 ml-1 block mb-1.5",
          className
        )}
        {...props}
      />
    )
  }
)
Label.displayName = "Label"
