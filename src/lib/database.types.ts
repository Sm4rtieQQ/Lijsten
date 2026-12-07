/**
 * Handgeschreven Supabase `Database` type — de enige plek waar de
 * tabelvormen worden gedeclareerd (zie AGENTS.md §7.2). Gedraagt zich als
 * de output van `supabase gen types`.
 *
 * Het uitnodigingssysteem (`invites`, `invite_claims`, `claim_invite`) is
 * verwijderd; registratie is nu open met e-mailbevestiging (§7.6).
 */
export interface Database {
  public: {
    Tables: {
      lists: {
        Row: {
          id: string;
          owner_id: string;
          title: string;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          title: string;
          position?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          title?: string;
          position?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      list_items: {
        Row: {
          id: string;
          list_id: string;
          text: string;
          done: boolean;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          list_id: string;
          text: string;
          done?: boolean;
          position?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          list_id?: string;
          text?: string;
          done?: boolean;
          position?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      /** Uit `supabase/tasks.sql` (LST-0050). */
      todo_lists: {
        Row: {
          id: string;
          owner_id: string;
          title: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          title: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          title?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      /** Uit `supabase/tasks.sql` (LST-0038, `todo_list_id` sinds LST-0050). */
      tasks: {
        Row: {
          id: string;
          owner_id: string;
          todo_list_id: string;
          name: string;
          description: string | null;
          planned_date: string | null;
          position: number;
          completed_at: string | null;
          completed_on: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          todo_list_id: string;
          name: string;
          description?: string | null;
          planned_date?: string | null;
          position?: number;
          completed_at?: string | null;
          completed_on?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          todo_list_id?: string;
          name?: string;
          description?: string | null;
          planned_date?: string | null;
          position?: number;
          completed_at?: string | null;
          completed_on?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    /** Uit `supabase/reorder.sql` (§7.3): volgorde opslaan in één request. */
    Functions: {
      reorder_items: {
        Args: { p_list_id: string; p_item_ids: string[] };
        Returns: undefined;
      };
      reorder_lists: {
        Args: { p_list_ids: string[] };
        Returns: undefined;
      };
      /** Uit `supabase/tasks.sql` (LST-0038). */
      reorder_tasks: {
        Args: { p_task_ids: string[] };
        Returns: undefined;
      };
      /** Uit `supabase/tasks.sql` (LST-0050). */
      reorder_todo_lists: {
        Args: { p_todo_list_ids: string[] };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type ListsRow = Database["public"]["Tables"]["lists"]["Row"];
export type ListItemsRow = Database["public"]["Tables"]["list_items"]["Row"];
export type TasksRow = Database["public"]["Tables"]["tasks"]["Row"];
export type TodoListsRow = Database["public"]["Tables"]["todo_lists"]["Row"];
