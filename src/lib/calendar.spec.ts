import { describe, expect, it } from "vitest";

import type { Task } from "../types/app";
import {
  CALENDAR_DAYS,
  calendarDays,
  changedByPull,
  dayMarks,
  earliestPage,
  weekStart,
} from "./calendar";
import { addDays } from "./localDate";
import { TASK_WINDOW_DAYS } from "./sync";
import { tasksForDay, unassignedTasks } from "./taskSelectors";

let counter = 0;
function task(overrides: Partial<Task> = {}): Task {
  counter += 1;
  return {
    id: `t${counter}`,
    todoListId: "L",
    name: `Taak ${counter}`,
    description: null,
    plannedDate: null,
    position: 0,
    completedAt: null,
    completedOn: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}
const done = (completedOn: string, overrides: Partial<Task> = {}): Task =>
  task({
    completedAt: `${completedOn}T10:00:00.000Z`,
    completedOn,
    ...overrides,
  });

describe("weekStart — de week begint op maandag (LST-0084)", () => {
  it("geeft voor elke dag van een week dezelfde maandag, ook op zondag", () => {
    for (let i = 0; i < 7; i += 1) {
      expect(weekStart(addDays("2026-12-28", i))).toBe("2026-12-28");
    }
    expect(weekStart("2026-12-27")).toBe("2026-12-21");
    expect(weekStart("2027-01-04")).toBe("2027-01-04");
  });

  it("gaat over een maand- en jaargrens", () => {
    expect(weekStart("2026-12-01")).toBe("2026-11-30");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
    expect(weekStart("2028-03-01")).toBe("2028-02-28");
  });
});

describe("calendarDays — vijf hele weken per pagina", () => {
  it("pagina 0 begint met deze week en loopt over het jaareinde", () => {
    const days = calendarDays("2026-12-30", 0);
    expect(days).toHaveLength(CALENDAR_DAYS);
    expect(days[0]).toBe("2026-12-28");
    expect(days[2]).toBe("2026-12-30");
    expect(days[4]).toBe("2027-01-01");
    expect(days.at(-1)).toBe("2027-01-31");
  });

  it("op zondag staat vandaag in de eerste week, niet erboven", () => {
    const days = calendarDays("2027-01-03", 0);
    expect(days[0]).toBe("2026-12-28");
    expect(days[6]).toBe("2027-01-03");
  });

  it("pagina's sluiten op elkaar aan, vooruit en terug", () => {
    for (const page of [-2, -1, 0, 1]) {
      const last = calendarDays("2026-12-30", page).at(-1) ?? "";
      expect(calendarDays("2026-12-30", page + 1)[0]).toBe(addDays(last, 1));
    }
    expect(calendarDays("2026-12-30", -2)[0]).toBe("2026-10-19");
    expect(calendarDays("2026-12-30", 1)[0]).toBe("2027-02-01");
  });

  it("kent 29 februari in een schrikkeljaar en alleen dan", () => {
    const leap = calendarDays("2028-02-15", 0);
    expect(leap).toContain("2028-02-29");
    expect(leap[leap.indexOf("2028-02-29") + 1]).toBe("2028-03-01");
    const plain = calendarDays("2027-02-15", 0);
    expect(plain[plain.indexOf("2027-02-28") + 1]).toBe("2027-03-01");
  });

  it.each([
    ["2026-03-29", "2026-03-23"],
    ["2026-10-25", "2026-10-19"],
  ])(
    "de week waarin de klok verspringt (%s) heeft zeven verschillende dagen",
    (clockChange, monday) => {
      const week = calendarDays(clockChange, 0).slice(0, 7);
      expect(week[0]).toBe(monday);
      expect(week[6]).toBe(clockChange);
      expect(new Set(week).size).toBe(7);
    },
  );
});

describe("earliestPage — niet verder terug dan het apparaat helemaal kent", () => {
  it("op 2026-12-30 is dat de pagina van 19 oktober", () => {
    expect(earliestPage("2026-12-30")).toBe(-2);
  });

  it.each([
    "2026-12-28", // maandag
    "2026-12-30",
    "2027-01-03", // zondag: de eerste dag van het venster is een maandag
    "2028-02-29",
    "2026-03-29", // klok vooruit
    "2026-10-25", // klok terug
  ])("%s: deze pagina past in het venster, de vorige niet meer", (today) => {
    const windowStart = addDays(today, -TASK_WINDOW_DAYS);
    const page = earliestPage(today);
    expect((calendarDays(today, page)[0] ?? "") >= windowStart).toBe(true);
    expect((calendarDays(today, page - 1)[0] ?? "") < windowStart).toBe(true);
  });

  it("de zondag hierboven heeft echt een maandag als eerste vensterdag", () => {
    const windowStart = addDays("2027-01-03", -TASK_WINDOW_DAYS);
    expect(weekStart(windowStart)).toBe(windowStart);
  });
});

describe("dayMarks — open en afgerond per dag", () => {
  const TODAY = "2026-12-30";
  const sample = [
    task({ plannedDate: TODAY }),
    task({ plannedDate: TODAY }),
    done(TODAY, { plannedDate: "2026-12-20" }),
    task({ plannedDate: "2027-01-01" }),
    done("2026-12-29"),
    // Vandaag afgerond, voor later gepland: telt vandaag, niet op de plandag.
    done(TODAY, { plannedDate: "2027-01-05" }),
    // Doorgerold en zonder datum: in Niet ingepland, op geen enkele dag.
    task({ plannedDate: "2026-12-29" }),
    task({ plannedDate: "2026-12-24" }),
    task(),
    // Een andere takenlijst.
    task({ todoListId: "M", plannedDate: TODAY }),
    done("2026-12-28", { todoListId: "M" }),
  ];

  it("telt per dag, en laat dagen zonder taken weg", () => {
    expect([...dayMarks(sample, "L", TODAY)].sort()).toEqual([
      ["2026-12-29", { open: 0, done: 1 }],
      ["2026-12-30", { open: 2, done: 2 }],
      ["2027-01-01", { open: 1, done: 0 }],
    ]);
  });

  it("is voor elke dag gelijk aan wat 'Per dag' toont (tasksForDay)", () => {
    for (const list of ["L", "M"]) {
      const marks = dayMarks(sample, list, TODAY);
      const days = [-1, 0, 1].flatMap((page) => calendarDays(TODAY, page));
      for (const day of days) {
        const shown = tasksForDay(sample, list, day, TODAY);
        const open = shown.filter((t) => t.completedAt === null).length;
        expect(marks.get(day) ?? { open: 0, done: 0 }, day).toEqual({
          open,
          done: shown.length - open,
        });
      }
    }
  });

  it("elke open taak telt op een dag of staat in Niet ingepland, nooit allebei", () => {
    const open = sample.filter(
      (t) => t.todoListId === "L" && t.completedAt === null,
    );
    expect(open).toHaveLength(6);
    for (const t of open) {
      const onDay = dayMarks([t], "L", TODAY).size === 1;
      const unassigned = unassignedTasks([t], "L", TODAY).length === 1;
      expect(onDay, t.plannedDate ?? "geen datum").toBe(!unassigned);
    }
    expect(unassignedTasks(sample, "L", TODAY)).toHaveLength(3);
  });

  it("zonder taken is er niets", () => {
    expect(dayMarks([], "L", TODAY).size).toBe(0);
  });
});

describe("changedByPull — wat een synchronisatie veranderde (LST-0087)", () => {
  const TODAY = "2026-12-30";
  const MON = "2027-01-04";
  const TUE = "2027-01-05";
  const planned = task({ id: "planned", plannedDate: MON });
  const loose = task({ id: "loose" });
  const before = [planned, loose];
  const changes = (after: Task[], from: Task[] = before) =>
    changedByPull(from, after, "L", TODAY);
  const NOTHING = { days: [], unassigned: false, taskIds: [] };

  it("een nieuwe taak: haar dag en de taak", () => {
    const added = task({ id: "added", plannedDate: TUE });
    expect(changes([...before, added])).toEqual({
      days: [TUE],
      unassigned: false,
      taskIds: ["added"],
    });
  });

  it("verplaatst tussen twee dagen: beide dagen", () => {
    const { days, unassigned, taskIds } = changes([
      { ...planned, plannedDate: TUE },
      loose,
    ]);
    expect(days.sort()).toEqual([MON, TUE]);
    expect(unassigned).toBe(false);
    expect(taskIds).toEqual(["planned"]);
  });

  it("afgerond: van de plandag naar de dag van afronden", () => {
    const { days, taskIds } = changes([
      {
        ...planned,
        completedAt: `${TODAY}T10:00:00.000Z`,
        completedOn: TODAY,
      },
      loose,
    ]);
    expect(days.sort()).toEqual([TODAY, MON]);
    expect(taskIds).toEqual(["planned"]);
  });

  it("afgerond op de plandag zelf: het totaal blijft gelijk, de dag telt wel", () => {
    const today = task({ id: "today", plannedDate: TODAY });
    const ticked = {
      ...today,
      completedAt: `${TODAY}T10:00:00.000Z`,
      completedOn: TODAY,
    };
    expect(changes([ticked], [today]).days).toEqual([TODAY]);
  });

  it("verwijderd: de dag, en geen taak om te tinten", () => {
    expect(changes([loose])).toEqual({
      days: [MON],
      unassigned: false,
      taskIds: [],
    });
    // Ook als er daarna niets meer over is.
    expect(changes([])).toEqual({ days: [MON], unassigned: true, taskIds: [] });
  });

  it("Niet ingepland: erbij, en ingepland door een ander apparaat", () => {
    expect(changes([...before, task({ id: "extra" })])).toEqual({
      days: [],
      unassigned: true,
      taskIds: ["extra"],
    });
    expect(changes([planned, { ...loose, plannedDate: TUE }])).toEqual({
      days: [TUE],
      unassigned: true,
      taskIds: ["loose"],
    });
  });

  it("een andere naam: alleen de taak", () => {
    expect(changes([{ ...planned, name: "Anders" }, loose])).toEqual({
      ...NOTHING,
      taskIds: ["planned"],
    });
  });

  it("een andere takenlijst telt niet; ernaartoe verplaatst wel", () => {
    const other = task({ id: "other", todoListId: "M", plannedDate: MON });
    expect(changes([...before, other])).toEqual(NOTHING);
    expect(
      changes([...before, { ...other, todoListId: "L" }], [...before, other]),
    ).toEqual({ days: [MON], unassigned: false, taskIds: ["other"] });
  });

  it("een eigen wijziging die terugkomt met een nieuwe tijd telt niet", () => {
    const later = "2026-12-30T12:00:00.000Z";
    expect(changes(before.map((t) => ({ ...t, updatedAt: later })))).toEqual(
      NOTHING,
    );
  });

  it("de eerste vulling telt niet", () => {
    expect(changes(before, [])).toEqual(NOTHING);
  });
});
