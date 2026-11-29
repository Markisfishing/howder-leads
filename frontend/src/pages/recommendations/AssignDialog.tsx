import { useState } from "react";

import { useAssignBatch } from "../../api/hooks";
import type { Dimensions } from "../../api/types";
import { Button } from "../../components/Button";
import { InlineError } from "../../components/StateView";
import { Modal } from "../../components/Modal";
import type { ListFilters } from "../../lib/filters";
import styles from "./Recommendations.module.css";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 目前審核佇列的篩選（國別、優先級…）；分配只會分「還沒人負責」的公司 */
  filters: ListFilters;
  users: Dimensions["users"];
  onDone: (message: string) => void;
}

/** 主管批次分配：勾選要參與的業務，把名單池照審核順序輪流平均分下去。 */
export function AssignDialog({ open, onOpenChange, filters, users, onDone }: Props) {
  const assign = useAssignBatch();
  const [picked, setPicked] = useState<number[]>([]);
  const [count, setCount] = useState(200);
  const candidates = users.filter((u) => u.role === "sales");
  const per = picked.length > 0 ? Math.ceil(count / picked.length) : 0;

  const toggle = (id: number) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const submit = () =>
    assign.mutate(
      { filters, userIds: picked, count },
      {
        onSuccess: (res) => {
          onDone(res.assigned === 0 ? "名單池沒有可分配的公司" : `已分配 ${res.assigned} 家給 ${picked.length} 位業務`);
          onOpenChange(false);
        },
      },
    );

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="批次分配名單"
      description="照審核順序（有聯絡人的優先、A 級先）輪流分給勾選的業務，只會分還沒人負責的公司。"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>取消</Button>
          <Button variant="primary" disabled={picked.length === 0} busy={assign.isPending} onClick={submit}>
            分配 {count} 家
          </Button>
        </>
      }
    >
      <fieldset className={styles.assignUsers}>
        <legend>參與的業務</legend>
        {candidates.length === 0 && <p>目前沒有業務帳號。</p>}
        {candidates.map((u) => (
          <label key={u.user_id} className={styles.assignUser}>
            <input type="checkbox" checked={picked.includes(u.user_id)} onChange={() => toggle(u.user_id)} />
            {u.display_name}
          </label>
        ))}
      </fieldset>
      <label className={styles.assignCount}>
        <span>分配幾家</span>
        <input
          type="number"
          min={1}
          max={5000}
          value={count}
          onChange={(e) => setCount(Math.max(1, Math.min(5000, Number(e.target.value) || 1)))}
        />
      </label>
      {picked.length > 0 && <p>每人約 {per} 家。</p>}
      <InlineError error={assign.error} />
    </Modal>
  );
}
