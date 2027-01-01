import type { OutboxEntry } from "../types/sync";

/** Eén regel in het venster met niet verstuurde wijzigingen (LST-0070). */
export interface ParkedChange {
  opId: string;
  /** De naam van het item, de taak of de lijst; anders `Een item` e.d. */
  name: string;
  /** Wat er gebeurde en waar, bv. `Item toegevoegd aan Boodschappen`. */
  detail: string;
  /** Wat er nog meer weggaat; te tonen na de eerste tik op `Weggooien`. */
  warning: string | null;
}

/** De titel van een lijst, of `undefined` als die niet (meer) bestaat. */
type TitleOf = (id: string) => string | undefined;

/**
 * Zet een geparkeerde operatie om in leesbare tekst. Alleen uit de operatie
 * zelf en de titels van de lijsten: ook iets wat op geen enkel scherm meer
 * staat, krijgt een regel. Nooit een foutcode of ruwe fout (§7.5). `withLater`:
 * weggooien neemt latere wijzigingen van hetzelfde mee (`discardsLater`); een
 * nieuwe lijst heeft daar haar eigen tekst voor.
 */
export function describeParked(
  entry: OutboxEntry,
  listTitle: TitleOf,
  todoListTitle: TitleOf,
  withLater = false,
): ParkedChange {
  const line = (
    name: string,
    detail: string,
    warning: string | null = withLater
      ? "Gooit ook latere wijzigingen hiervan weg."
      : null,
  ): ParkedChange => ({ opId: entry.opId, name, detail, warning });
  /** `<wat> aan <lijst>`; zonder lijst alleen wat er gebeurde. */
  const within = (
    what: string,
    preposition: "aan" | "in",
    title: string | undefined,
  ): string => (title ? `${what} ${preposition} ${title}` : what);

  switch (entry.type) {
    case "item.create":
      return line(
        entry.item.text,
        within("Item toegevoegd", "aan", listTitle(entry.item.listId)),
      );
    case "item.update":
      return line(
        entry.item.text,
        within("Item gewijzigd", "in", listTitle(entry.item.listId)),
      );
    case "item.delete": {
      const title = listTitle(entry.listId);
      return line(
        "Een item",
        title ? `Verwijderd uit ${title}` : "Item verwijderd",
      );
    }
    case "item.reorder":
      return line(
        listTitle(entry.listId) ?? "Een lijstje",
        "Volgorde gewijzigd",
      );
    case "list.create":
      return line(
        entry.title,
        "Lijstje toegevoegd",
        "Gooit ook alles in dit lijstje weg.",
      );
    case "list.update":
      return line(entry.title, "Lijstje gewijzigd");
    case "list.delete":
      return line("Een lijstje", "Lijstje verwijderd");
    case "list.reorder":
      return line("Mijn lijstjes", "Volgorde gewijzigd");
    case "task.create":
      return line(
        entry.task.name,
        within("Taak toegevoegd", "aan", todoListTitle(entry.task.todoListId)),
      );
    case "task.update":
      return line(
        entry.task.name,
        within("Taak gewijzigd", "in", todoListTitle(entry.task.todoListId)),
      );
    case "task.delete":
      return line("Een taak", "Taak verwijderd");
    case "task.reorder":
      return line(
        todoListTitle(entry.todoListId) ?? "Een takenlijst",
        "Volgorde gewijzigd",
      );
    case "todo_list.create":
      return line(
        entry.todoList.title,
        "Takenlijst toegevoegd",
        "Gooit ook alles in deze takenlijst weg.",
      );
    case "todo_list.update":
      return line(entry.todoList.title, "Takenlijst gewijzigd");
    case "todo_list.delete":
      return line("Een takenlijst", "Takenlijst verwijderd");
    case "todo_list.reorder":
      return line("Mijn taken", "Volgorde gewijzigd");
    default:
      // Een operatie uit een nieuwere app-versie (`UNKNOWN_OPERATION_CODE`).
      return {
        opId: (entry as OutboxEntry).opId,
        name: "Een wijziging",
        detail: "Onbekende wijziging",
        warning: null,
      };
  }
}
