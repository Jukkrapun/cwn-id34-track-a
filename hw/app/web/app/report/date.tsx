"use client";

export default function ReportDate({ date }: { date: string }) {
  return <label>วันที่รับภาพ (เวลาไทย) <input type="date" data-testid="report-date" value={date}
    onChange={e => { if (e.target.value) location.assign("/report?date=" + e.target.value); }} /></label>;
}
