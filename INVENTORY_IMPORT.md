# Approved main inventory handoff

The approved input is the byte-for-byte SQLite blob at `backend/database/pharmasense_updated.db` in commit `5fc89081e53965796ddb6228ac66197bb5001cf3`. Its SHA-256 is `70c0b4d8d238a130e0b15b6d4207fd75909530fe99db952748ef3546b8626d02`. The same filename in the current checkout is the bundled clean catalogue.

Use an access-controlled checkout or request the exact file and checksum from the store owner. Keep the input, backups, and generated reports in a protected directory outside the checkout. This extraction works from a checkout with the approved commit available, including PowerShell versions whose redirection treats binary output as text.

```sh
python -c "import pathlib,subprocess,sys; pathlib.Path(sys.argv[1]).open('xb').write(subprocess.check_output(['git','show','5fc89081e53965796ddb6228ac66197bb5001cf3:backend/database/pharmasense_updated.db']))" "APPROVED_INPUT_PATH"
python -c "import hashlib,pathlib,sys; print(hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest())" "APPROVED_INPUT_PATH"
```

1. Check the source SHA-256. The importer independently checks that hash and queries a private copy of the verified bytes.
2. Identify the intended store with `manage.py preflight` and back it up with the SQLite backup command. Record the backup SHA-256 and store ID. Restore to a new rehearsal path and migrate the copy before importing. [Store backup and restore](PHASE_4_ROLLOUT.md)
3. Preview the merge. Review `heldBatches`, `batchConflicts`, `packageDifferences`, and groups of same names with different SKUs. Missing costs, suppliers, and units remain review items. A sealed-bottle conversion requires matching package evidence. The owner approves any corrections separately.
4. Apply on the rehearsal copy and compare counts and units with the preview. Rerun the apply on that copy and confirm the matching batches are skipped. Confirm SQLite integrity, foreign keys, and opening movements before using a planned maintenance window for a live apply.

```sh
python backend/manage.py import-main-inventory --source "APPROVED_INPUT_PATH" --database "REHEARSAL_COPY_PATH"
python backend/manage.py import-main-inventory --source "APPROVED_INPUT_PATH" --database "REHEARSAL_COPY_PATH" --apply
```

The release rehearsal on the bundled starter catalogue added 296 SKUs and 1,311 batches/opening movements, held 296 source batches, and found zero conflicts. The dry run left the source and target bytes unchanged. A repeated apply skipped 1,311 matched batches. Existing stores can have different results, so review the preview from the intended store copy.
