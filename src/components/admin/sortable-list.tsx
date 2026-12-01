"use client";

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";

/**
 * The drag handle ⠿ for every reorderable admin list: a wide grab area (40px, 44px on a phone),
 * a clear icon, and the hand cursor (grab → grabbing while dragging).
 */
export const DRAG_HANDLE_CLASS =
  "inline-flex h-10 w-10 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-lg text-coffee/60 transition-colors hover:bg-beige/60 hover:text-dark-brown active:cursor-grabbing dark:hover:bg-white/10 max-sm:h-11 max-sm:w-11";
import { cn } from "@/lib/utils";

interface SortableListProps<T extends { id: string }> {
  items: T[];
  onReorder: (items: T[]) => void;
  renderItem: (item: T, dragHandle: React.ReactNode) => React.ReactNode;
  className?: string;
  /** The handle's label for screen readers (in the page language). */
  handleLabel?: string;
}

function SortableItem<T extends { id: string }>({
  item,
  renderItem,
  handleLabel,
}: {
  item: T;
  renderItem: (item: T, dragHandle: React.ReactNode) => React.ReactNode;
  handleLabel?: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const dragHandle = (
    <button
      type="button"
      className={DRAG_HANDLE_CLASS}
      {...attributes}
      {...listeners}
      aria-label={handleLabel ?? "Drag to reorder"}
    >
      <GripVertical className="h-5 w-5" aria-hidden />
    </button>
  );

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(isDragging && "relative z-10 opacity-90")}
    >
      {renderItem(item, dragHandle)}
    </div>
  );
}

export function SortableList<T extends { id: string }>({
  items,
  onReorder,
  renderItem,
  className,
  handleLabel,
}: SortableListProps<T>) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const newIndex = items.findIndex((i) => i.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    onReorder(arrayMove(items, oldIndex, newIndex));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className={className}>{items.map((item) => (
          <SortableItem key={item.id} item={item} renderItem={renderItem} handleLabel={handleLabel} />
        ))}</div>
      </SortableContext>
    </DndContext>
  );
}
