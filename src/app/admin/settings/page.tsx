import type { Metadata } from "next";
import { listSettings, runtimeFlags } from "@/lib/settings";
import { requirePageStaff } from "@/lib/page-auth";
import { SettingsEditor } from "@/components/admin/AdminTools";
import { Badge } from "@/components/ui";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  const staff = await requirePageStaff();
  const settings = listSettings();
  const flags = runtimeFlags();
  const canEdit = staff.roles.includes("ADMIN");

  return (
    <div className="stack" style={{ gap: "1.25rem" }}>
      <div className="grid grid-2" style={{ alignItems: "start", gap: "1.25rem" }}>
        <div className="card stack">
          <div className="row-between">
            <h3 style={{ fontSize: "1.15rem" }}>Platform settings</h3>
            <Badge tone="muted">Admin only</Badge>
          </div>
          {canEdit ? (
            <SettingsEditor settings={settings} />
          ) : (
            <div className="table-wrap" style={{ border: 0 }}>
              <table className="data" style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {settings.map((setting) => (
                    <tr key={setting.key}>
                      <td className="mono tiny">{setting.key}</td>
                      <td>{setting.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: "1.25rem" }}>
          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Provider configuration</h3>
            <div className="spec-list">
              <div className="spec-row">
                <span>Payment provider</span>
                <span>
                  <Badge tone={flags.paymentConfigured ? "success" : "gold"}>{flags.paymentProvider}</Badge>
                </span>
              </div>
              <div className="spec-row">
                <span>Notification provider</span>
                <span>
                  <Badge tone={flags.notificationsConfigured ? "success" : "gold"}>
                    {flags.notificationProvider}
                  </Badge>
                </span>
              </div>
              <div className="spec-row">
                <span>Dev payment simulator</span>
                <span>{flags.devPaymentSimulation ? "enabled" : "disabled"}</span>
              </div>
              <div className="spec-row">
                <span>Demo data banner</span>
                <span>{flags.demoDataEnabled ? "shown" : "hidden"}</span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              Provider credentials live in environment secrets, never in the database or
              browser bundle. Changing them requires a deployment with the new values.
            </p>
          </div>

          <div className="card stack">
            <h3 style={{ fontSize: "1.15rem" }}>Open decisions affecting settings</h3>
            <div className="spec-list small">
              <div className="spec-row">
                <span>Commission rate</span>
                <span>D-12</span>
              </div>
              <div className="spec-row">
                <span>Delivery fee model</span>
                <span>D-07</span>
              </div>
              <div className="spec-row">
                <span>Public price components</span>
                <span>D-06</span>
              </div>
              <div className="spec-row">
                <span>Cancellation window</span>
                <span>D-08</span>
              </div>
            </div>
            <p className="note" style={{ margin: 0 }}>
              Defaults are safe but provisional. Confirm each with the business owner before
              enabling production traffic.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
