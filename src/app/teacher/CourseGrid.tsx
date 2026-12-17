"use client";
import { useState, useTransition, type ReactNode } from "react";
import { saveCourseOrder } from "./actions";

// 课程方块网格：点「调整顺序」后，每个方块出现左移/右移按钮，也可以直接拖动；点「完成」保存
export function CourseGrid({ items, extra }: { items: { id: string; node: ReactNode }[]; extra: ReactNode }) {
  const [order, setOrder] = useState<string[] | null>(null); // null = 非编辑状态
  const [drag, setDrag] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const editing = order !== null;
  const list = editing ? order.map((id) => items.find((x) => x.id === id)).filter((x): x is (typeof items)[number] => !!x) : items;
  const move = (from: number, to: number) => {
    if (!order || to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setOrder(next);
  };
  const done = () => order && start(async () => { await saveCourseOrder(order); setOrder(null); });
  return (
    <>
      <div className="-mt-2 flex items-center gap-2">
        {editing ? (
          <>
            <button className="btn-primary" disabled={pending} onClick={done}>{pending ? "保存中…" : "完成"}</button>
            <button className="btn-ghost" disabled={pending} onClick={() => setOrder(null)}>取消</button>
            <span className="text-xs text-slate-500">拖动方块，或点 ◀ ▶ 调整位置</span>
          </>
        ) : (
          items.length > 1 && <button className="btn-outline" onClick={() => setOrder(items.map((x) => x.id))}>调整顺序</button>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {list.map((x, i) =>
          editing ? (
            <div
              key={x.id} draggable
              onDragStart={() => setDrag(x.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => drag && move(order.indexOf(drag), i)}
              onDragEnd={() => setDrag(null)}
              className={`relative cursor-grab rounded-2xl ring-2 ring-brand-200 ${drag === x.id ? "opacity-40" : ""}`}
            >
              <div className="pointer-events-none select-none">{x.node}</div>
              <div className="absolute inset-x-0 top-2 flex justify-between px-2">
                <button type="button" className="btn-outline !px-2 !py-1 bg-white" disabled={i === 0} onClick={() => move(i, i - 1)}>◀</button>
                <button type="button" className="btn-outline !px-2 !py-1 bg-white" disabled={i === list.length - 1} onClick={() => move(i, i + 1)}>▶</button>
              </div>
            </div>
          ) : (
            <div key={x.id} className="contents">{x.node}</div>
          ),
        )}
        {!editing && extra}
      </div>
    </>
  );
}
