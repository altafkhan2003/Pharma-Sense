# Hosted shop workspaces

One application serves multiple private shop databases. The registry only maps shop identities and account emails to databases. Each email can sign in to one shop. Public registration verifies email and creates a shop with an empty inventory. Owners add staff from **Users**.

## Initialize and enable

1. Keep the registry, shop databases, backups, and application secrets in private storage outside the code and static-file paths. Use directories with mode `0700` and database files with mode `0600`. Put the registry and the shop files on the same filesystem. Keep SQLite in `DELETE` journal mode for atomic account changes across both files.
2. Using the deployed virtual environment, back up the existing store with `backend/manage.py backup --source CURRENT_DB --backup REHEARSAL_DB`. Run `initialize-shop-registry --registry REHEARSAL_REGISTRY` and `adopt-shop --registry REHEARSAL_REGISTRY --database REHEARSAL_DB`. Use the rehearsal registry to test existing sign-in and new shop isolation.
3. Deploy the new code with the original configuration first. Set `PHARMASENSE_MAINTENANCE=true`, reload, and verify that requests to `/api/auth/setup` return maintenance status. Create a final backup, initialize the live registry, and adopt the existing **live** database. Adoption indexes its accounts and preserves the shop database, passwords, and data.
4. Configure the runtime with the following private environment values and reload. Use absolute paths. Users sign in again because hosted sessions now carry the shop ID.

   ```dotenv
   PHARMASENSE_SHOP_REGISTRY=/private/path/shop-registry.sqlite3
   PHARMASENSE_SHOP_DATABASE_DIR=/private/path/shops
   PHARMASENSE_SHOP_SIGNUP_ENABLED=false
   PHARMASENSE_MAINTENANCE=false
   ```

5. Verify the existing owner, stock, and staff. Verify real OTP delivery with the hosted mail configuration and an isolated registry. Check available disk space. Set `PHARMASENSE_SHOP_SIGNUP_ENABLED=true`, reload, and verify that **Register a shop** appears and that `/api/auth/setup` reports registration available.

## Backup and recovery

- Set `PHARMASENSE_MAINTENANCE=true` and reload before taking a set backup. Pause CLI writes and run `backend/manage.py backup-shops --registry LIVE_REGISTRY --backup NEW_BACKUP_DIRECTORY`. Keep the private directory and manifest together. A directory containing `.incomplete` is a failed backup. Turn maintenance off and reload afterwards.
- For a recovery, use a matching backup set from the same instant. Restore the shop files using the existing verified `restore` command to clear sessions and pending codes. Rebuild a fresh registry by adopting each restored file and verify the saved account mappings and shop identities. Keep the previous files available until sign-in and stock checks pass.
- To pause public signup, set `PHARMASENSE_SHOP_SIGNUP_ENABLED=false` and reload. Existing shops keep their sign-in and staff features. After real shops register, keep the registry and their databases online during app rollbacks. Use a registry-compatible release.
- Staff changes on an adopted shop go through the application so the directory and shop remain consistent. The standalone provisioning and demo seed commands are for stores outside the hosted registry.
