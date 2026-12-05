import * as Slot from '@rn-primitives/slot';
import * as React from 'react';
import { Text as RNText } from 'react-native';
import { cn } from '@/lib/utils';
import { useGuiCopyLabel } from '@/lib/bm/gui-copy';

const TextClassContext = React.createContext<string | undefined>(undefined);

function Text({
  className,
  asChild = false,
  ...props
}: React.ComponentProps<typeof RNText> & {
  ref?: React.RefObject<RNText>;
  asChild?: boolean;
}) {
  const textClass = React.useContext(TextClassContext);
  const Component = asChild ? Slot.Text : RNText;
  const children = useGuiCopyLabel(props.children);
  return <Component className={cn('web:select-text', textClass, className)} {...props} children={asChild ? props.children : children} />;
}

export { Text, TextClassContext };
