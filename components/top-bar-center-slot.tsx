import {
  createContext,
  useContext,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

type TopBarCenterSlot = {
  element: HTMLElement | null;
  setElement: (element: HTMLElement | null) => void;
};

const TopBarCenterSlotContext = createContext<TopBarCenterSlot | null>(null);

/** Lets a page place actions in the middle of the top bar (see `TopBarCenterPortal`). */
export const TopBarCenterSlotProvider = ({ children }: PropsWithChildren) => {
  const [element, setElement] = useState<HTMLElement | null>(null);
  return (
    <TopBarCenterSlotContext.Provider value={{ element, setElement }}>
      {children}
    </TopBarCenterSlotContext.Provider>
  );
};

/** Rendered by the top bar; absolutely centered so it does not shift the menu or the right-hand actions. */
export const TopBarCenterSlotTarget = () => {
  const slot = useContext(TopBarCenterSlotContext);
  return (
    <div
      ref={slot?.setElement}
      data-testid="top-bar-center-slot"
      css={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 2,
        display: 'flex',
        alignItems: 'center',
        lineHeight: 1,
        '&:empty': { display: 'none' },
      }}
    />
  );
};

/** Renders children into the top bar center while mounted; context of the caller is preserved. */
export const TopBarCenterPortal = ({ children }: { children: ReactNode }) => {
  const slot = useContext(TopBarCenterSlotContext);
  return slot?.element ? createPortal(children, slot.element) : null;
};
