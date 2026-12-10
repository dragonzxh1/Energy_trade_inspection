from __future__ import annotations

import unittest
import os
import uuid
from datetime import date

import psycopg

from intelligence.market_pipeline.section_granularity import merge_pending_sections, plan_section_merges


class SectionGranularityTest(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("ETI_TEST_POSTGRES_DSN"), "requires a test PostgreSQL connection")
    def test_merge_reclassifies_the_combined_text_in_postgres(self):
        today = date.today()
        with psycopg.connect(os.environ["ETI_TEST_POSTGRES_DSN"]) as conn:
            conn.execute("SET LOCAL search_path = pg_temp")
            conn.execute("""CREATE TEMP TABLE source_documents(id uuid PRIMARY KEY, market_date date,
                source_verified boolean, processing_status text, needs_review boolean);
                CREATE TEMP TABLE document_sections(id uuid PRIMARY KEY, source_document_id uuid,
                section_index int, section_title text, page_start int, section_text text, section_type text,
                fact_extraction_attempts int DEFAULT 0, fact_extraction_status text DEFAULT 'skipped',
                fact_extraction_reason_code text DEFAULT 'SKIPPED_TOO_SHORT', section_priority int,
                triage_version text, triage_category text, triage_score int, triage_reasons jsonb,
                dify_eligible boolean DEFAULT false, triaged_at timestamptz, updated_at timestamptz);
                CREATE TEMP TABLE section_merge_records(id serial PRIMARY KEY,merge_id text UNIQUE,
                merge_version text,source_document_id uuid,anchor_section_id uuid,member_section_ids jsonb,
                original_anchor_text text,merged_text text,merged_text_hash text,merge_reason text,active boolean DEFAULT true)""")
            for title, text in [("Cargo", "Crude oil cargo loading on vessel 31. "),
                                ("Notes", "General background for readers. ")]:
                doc = uuid.uuid4()
                conn.execute("INSERT INTO source_documents VALUES (%s,%s,true,'parsed',false)", (doc,today))
                for i in range(2):
                    conn.execute("""INSERT INTO document_sections
                        (id,source_document_id,section_index,section_title,page_start,section_text)
                        VALUES (%s,%s,%s,%s,1,%s)""", (uuid.uuid4(),doc,i,title,text*2))
            self.assertEqual(merge_pending_sections(conn,today,today), 2)
            self.assertEqual(merge_pending_sections(conn,today,today), 0)
            rows = conn.execute("""SELECT section_title,dify_eligible,fact_extraction_status,fact_extraction_reason_code
                FROM document_sections WHERE section_index=0 ORDER BY section_title""").fetchall()
            self.assertEqual(rows, [("Cargo",True,"pending","ELIGIBLE_HIGH_VALUE"),
                                    ("Notes",False,"skipped","SKIPPED_NO_CONCRETE_EVIDENCE")])

    def test_merges_adjacent_same_page_title_short_sections(self):
        rows=[
            {"id":"1","source_document_id":"A","section_index":0,"section_title":"Gasoline","page_start":1,"section_text":"a"*100},
            {"id":"2","source_document_id":"A","section_index":1,"section_title":"Gasoline","page_start":1,"section_text":"b"*200},
        ]
        groups=plan_section_merges(rows)
        self.assertEqual(groups[0].member_ids,["1","2"])

    def test_does_not_merge_across_page_title_or_document(self):
        rows=[
            {"id":"1","source_document_id":"A","section_index":0,"section_title":"Gasoline","page_start":1,"section_text":"a"*100},
            {"id":"2","source_document_id":"A","section_index":1,"section_title":"Diesel","page_start":1,"section_text":"b"*100},
            {"id":"3","source_document_id":"B","section_index":2,"section_title":"Diesel","page_start":1,"section_text":"c"*100},
        ]
        self.assertEqual(plan_section_merges(rows),[])

    def test_respects_maximum_merged_length(self):
        rows=[
            {"id":"1","source_document_id":"A","section_index":0,"section_title":"LNG","page_start":1,"section_text":"a"*170},
            {"id":"2","source_document_id":"A","section_index":1,"section_title":"LNG","page_start":1,"section_text":"b"*2990},
        ]
        self.assertEqual(plan_section_merges(rows),[])


if __name__=="__main__": unittest.main()
