"use client";

import { useState } from "react";
import type { InviteRoleOption } from "@/lib/papers";

const selectClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2.5 text-staff-strong";

export function InviteFields({
  roles,
  completeByDefault,
}: {
  roles: InviteRoleOption[];
  completeByDefault: string;
}) {
  const [code, setCode] = useState("");
  const [duration, setDuration] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [randomCount, setRandomCount] = useState("");
  const role = roles.find((row) => row.code === code);
  const roundsOnly = role?.kind === "rounds";

  function chooseRole(next: string) {
    setCode(next);
    setSelected([]);
    setRandomCount("");
  }

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  return (
    <>
      <label className="block space-y-1.5">
        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Role</span>
        <select
          name="trackCode"
          required
          value={code}
          onChange={(event) => chooseRole(event.target.value)}
          className={selectClass}
        >
          <option value="" disabled>
            Select a role
          </option>
          {roles.map((row) => (
            <option key={row.code} value={row.code}>
              {row.label}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="inviteKind" value={roundsOnly ? "rounds" : "assessment"} />
      {role && roundsOnly ? (
        <p className="text-sm leading-6 text-staff-body">
          This role has no online test. Add the candidate, then keep each hiring stage on their
          record.
        </p>
      ) : role ? (
        <fieldset className="space-y-2">
          <legend className="text-xs uppercase tracking-[0.16em] text-staff-muted">
            Assessments for this candidate
          </legend>
          {role.assessments.length === 0 ? (
            <p className="text-sm leading-6 text-staff-body">
              This role has no ready assessment yet. Add one on the role first.
            </p>
          ) : (
            <>
              <p className="text-sm leading-6 text-staff-body">
                Tick the assessments to send. If you tick none, enter how many to pick at
                random from this role. The candidate sees the chosen tasks on one page.
              </p>
              {role.assessments.map((paper) => (
                <label key={paper.id} className="flex items-start gap-2 text-sm text-staff-text">
                  <input
                    type="checkbox"
                    name="assessmentId"
                    value={paper.id}
                    checked={selected.includes(paper.id)}
                    onChange={() => toggle(paper.id)}
                    className="mt-1"
                  />
                  <span>{paper.label}</span>
                </label>
              ))}
              {selected.length === 0 ? (
                <label className="mt-3 block space-y-1.5">
                  <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                    Or pick this many at random
                  </span>
                  <input
                    name="randomCount"
                    type="number"
                    min={1}
                    max={role.assessments.length}
                    value={randomCount}
                    onChange={(event) => setRandomCount(event.target.value)}
                    placeholder={`1 to ${role.assessments.length}`}
                    className={selectClass}
                  />
                </label>
              ) : null}
            </>
          )}
        </fieldset>
      ) : null}
      {roundsOnly ? null : (
      <>
      <label className="block space-y-1.5">
        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
          Complete by (India time)
        </span>
        <input
          name="completeBy"
          type="datetime-local"
          required
          defaultValue={completeByDefault}
          className={selectClass}
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
          Test duration (minutes)
        </span>
        <input
          name="durationMin"
          type="number"
          required
          min={15}
          max={120}
          placeholder="e.g. 40 or 60"
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
          className={selectClass}
        />
        <span className="text-xs text-staff-muted">
          This candidate’s paper is built to this time. 15–120 minutes.
        </span>
      </label>
      </>
      )}
    </>
  );
}
