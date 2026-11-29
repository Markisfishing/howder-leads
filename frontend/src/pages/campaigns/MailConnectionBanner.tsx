import { useMailConnection, useMailConnectionActions } from "../../api/hooks";
import { Button } from "../../components/Button";
import { InlineError } from "../../components/StateView";
import c from "./Campaigns.module.css";

/** Outlook 寄信連結狀態（M2-07c、ADR 0005）。sandbox 只提示「不會真的寄出」。 */
export function MailConnectionBanner() {
  const { data } = useMailConnection();
  const { connect, disconnect } = useMailConnectionActions();
  if (!data) return null;

  if (data.mail_mode === "sandbox") return null;
  // 共用測試信箱（ADR 0008）：live 但不需要連結，所有業務從同一個信箱寄出
  if (data.status === "not_required") {
    return (
      <div className={c.banner} role="note">
        <p>使用共用測試信箱寄信。</p>
      </div>
    );
  }

  const warn = data.status !== "connected";
  return (
    <div className={`${c.banner} ${warn ? c.bannerWarn : ""}`} role={warn ? "alert" : "note"}>
      {data.status === "connected" && (
        <p>Outlook 已連結，信從您的信箱寄出。</p>
      )}
      {data.status === "not_connected" && <p>寄信前請先連結 Outlook。</p>}
      {data.status === "needs_reconnect" && (
        <p>Outlook 連結已失效，排程的信已暫停，重新連結後會繼續寄。</p>
      )}
      {connect.data && connect.data.resumed > 0 && <p>已恢復 {connect.data.resumed} 封暫停的信。</p>}
      <div className={c.tags}>
        {data.status === "connected" ? (
          <Button size="sm" busy={disconnect.isPending} onClick={() => disconnect.mutate()}>
            取消連結
          </Button>
        ) : (
          <Button size="sm" variant="primary" busy={connect.isPending} onClick={() => connect.mutate()}>
            {data.status === "needs_reconnect" ? "重新連結 Outlook" : "連結 Outlook"}
          </Button>
        )}
      </div>
      <InlineError error={connect.error ?? disconnect.error} />
    </div>
  );
}
