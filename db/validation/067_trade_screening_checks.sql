SELECT count(*) AS safe_trade_with_incomplete_screening
FROM trade_sessions
WHERE result_json->>'verdict' = 'safe'
  AND (result_json->'relatedPartyCheck'->>'status' = 'incomplete'
       OR result_json->'sanctionsSnapshot'->>'status' <> 'current');

SELECT count(*) AS incomplete_monitoring_baseline
FROM watched_trades
WHERE jsonb_array_length(last_complete_screening->'issues') > 0;
