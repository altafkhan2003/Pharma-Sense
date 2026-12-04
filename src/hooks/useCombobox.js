import { useEffect, useId, useState } from "react";

export function useCombobox({
  items,
  onSelect,
  enabled = true,
  isDisabled = () => false,
  hasMore,
  onMore,
  keepOpenOnTab = false,
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(null);
  const expanded = open && enabled;
  const index = cursor === "last" ? items.length - 1 : cursor;
  const activeId =
    expanded && index != null && items[index]
      ? `${id}-option-${index}`
      : undefined;

  useEffect(() => {
    document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  function close() {
    setOpen(false);
    setCursor(null);
  }

  function searchChanged() {
    setCursor(null);
    setOpen(true);
  }

  function select(item) {
    if (isDisabled(item)) return;
    onSelect(item);
    close();
  }

  function onKeyDown(event) {
    if (event.nativeEvent.isComposing || !enabled) return;
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "Tab") {
      if (!keepOpenOnTab) close();
      return;
    }
    if (event.key === "Enter" && activeId) {
      event.preventDefault();
      select(items[index]);
      return;
    }
    if (
      ["ArrowDown", "ArrowUp"].includes(event.key) &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      event.preventDefault();
      setOpen(true);
      if (event.altKey) return;
      const down = event.key === "ArrowDown";
      if (!items.length || cursor === null) {
        setCursor(down ? 0 : "last");
      } else if (down && index === items.length - 1 && hasMore) {
        onMore();
        setCursor(items.length);
      } else if (index < items.length) {
        setCursor((index + (down ? 1 : -1) + items.length) % items.length);
      } else if (!down) {
        setCursor("last");
      }
    }
  }

  return {
    expanded,
    listId: id,
    close,
    searchChanged,
    inputProps: {
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": expanded,
      "aria-controls": expanded ? id : undefined,
      "aria-activedescendant": activeId,
      onFocus: () => setOpen(true),
      onClick: () => setOpen(true),
      onKeyDown,
    },
    optionProps(i) {
      return {
        id: `${id}-option-${i}`,
        role: "option",
        tabIndex: -1,
        "aria-selected": activeId != null && index === i,
        "aria-disabled": isDisabled(items[i]) || undefined,
        onMouseDown: (event) => event.preventDefault(),
        onClick: () => select(items[i]),
      };
    },
    onBlur(event) {
      if (!event.currentTarget.contains(event.relatedTarget)) close();
    },
  };
}
