# Setting up and looking after the backup store (Backblaze)

For: project owner, with the Chief AI · 2027-01-02 · **Draft: not tried on a real account.** Written from Backblaze's own pages; names on its screens may differ. The PowerShell boxes were run on 2027-01-02 against a small stand-in on one PC, not against Backblaze. Rules: `SKILL.md` §2.18 and §16.93, ADR 0062, ADR 0066. Server commands: `infra/README.md` section 8.

**Before you start**
- The Backblaze account is the clinic's. The clinic owner knows that you sign in to it every week, and that this look becomes hers, or someone's she names, at the handover (ADR 0066).
- **Never put the account's master key on the server**, in chat, in a screenshot or in a file. You paste every key yourself.
- Parts 2, 3 and 4 run in **Windows PowerShell on your own PC**, in one window, one box at a time. Nothing needs to be installed. Close the window when you finish: that forgets the keys.
- If a box shows something other than what is written here, stop and tell the Chief AI. Never send a key.

## Part 1. The account and the bucket (once, on Backblaze's website)
1. Create the account with the region **EU Central**. It can't be changed later.
2. Turn on two-step sign-in, with an authenticator app if it is offered. Keep the sign-in in the password manager.
3. Make one **private** bucket, used for nothing else.
4. On the **Buckets** page, open the bucket's **Lifecycle Settings**. Choose **Keep prior versions for this number of days** and enter **14**. Save with **Update Bucket**.
5. Note the bucket's name and its **Endpoint**. If the Endpoint names a region in the US or Canada, stop: the account is in the wrong region.
6. On the **Application Keys** page, under **Master Application Key**, choose **Generate New Master Application Key** and put both values in the password manager. It is shown once. Making a new one later stops the old one.

## Part 2. Make the server's key (on your PC)
Backblaze's page offers only "Read and Write", "Read Only" and "Write Only", and does not say whether "Read and Write" can delete for good. So we make the key with these boxes, which name each right.

1. Load four small helpers. Prints nothing:
   ```powershell
   [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
   function Connect-Store {
     $id = (Read-Host 'keyID').Trim()
     $secret = Read-Host 'applicationKey (nothing readable shows)' -AsSecureString
     $plain = (New-Object Net.NetworkCredential('', $secret)).Password.Trim()
     $basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${id}:$plain"))
     Invoke-RestMethod -Uri 'https://api.backblazeb2.com/b2api/v4/b2_authorize_account' -Headers @{ Authorization = "Basic $basic" }
   }
   function Invoke-Store($who, $call, $body) {
     Invoke-RestMethod -Method Post -Uri ($who.apiInfo.storageApi.apiUrl + "/b2api/v4/$call") -Headers @{ Authorization = $who.authorizationToken } -ContentType 'application/json' -Body ($body | ConvertTo-Json -Depth 6)
   }
   function Test-Refused($who, $call, $body) {
     try { $null = Invoke-Store $who $call $body; 'NOT REFUSED: stop and tell the Chief AI' }
     catch {
       $said = "$($_.ErrorDetails.Message)"
       if (-not $said -and $_.Exception.Response) {
         $stream = $_.Exception.Response.GetResponseStream()
         if ($stream.CanSeek) { $stream.Position = 0 }
         $said = (New-Object IO.StreamReader($stream)).ReadToEnd()
       }
       if ($said -match '"code"\s*:\s*"unauthorized"') { 'refused, as it should be' } else { "UNCLEAR: stop and tell the Chief AI. $($_.Exception.Message) $said" }
     }
   }
   function Get-StoreVersions($who, $bucketId, $prefix) {
     $body = @{ bucketId = $bucketId; prefix = $prefix; maxFileCount = 1000 }
     do {
       $page = Invoke-Store $who 'b2_list_file_versions' $body
       $page.files
       $body.startFileName = $page.nextFileName
       $body.startFileId = $page.nextFileId
     } while ($page.nextFileName)
   }
   ```
2. Sign in with the **master key**. It asks for the keyID, then the key:
   ```powershell
   $account = Connect-Store
   ```
3. Find the bucket. It asks for the bucket's name:
   ```powershell
   $bucket = (Invoke-Store $account 'b2_list_buckets' @{ accountId = $account.accountId; bucketName = (Read-Host 'bucket name').Trim() }).buckets[0]
   ```
4. Check the 14 days. It must print `allPrivate`, then `1 rule(s)`, `14 days` and `all files: True`:
   ```powershell
   $bucket.bucketType; $rules = @($bucket.lifecycleRules); "$($rules.Count) rule(s)"; "$($rules[0].daysFromHidingToDeleting) days"; "all files: $($rules[0].fileNamePrefix -eq '')"
   ```
5. Make the key:
   ```powershell
   $made = Invoke-Store $account 'b2_create_key' @{ accountId = $account.accountId; keyName = 'lfh-prod-backup'; bucketIds = @($bucket.bucketId); capabilities = @('listBuckets', 'readBuckets', 'listFiles', 'readFiles', 'writeFiles') }
   ```
6. Check its rights. It must print exactly these five, in any order: `listBuckets, readBuckets, listFiles, readFiles, writeFiles`, then `only this bucket: True`. **Anything else: stop.**
   ```powershell
   $made.capabilities -join ', '; "only this bucket: $((@($made.bucketIds) -join ',') -eq $bucket.bucketId)"
   ```
7. Show the key. **It can be shown only now.** Copy both lines into the password manager, then go on to `infra/README.md` 8.2 step 5:
   ```powershell
   $made.applicationKeyId; $made.applicationKey
   ```
8. Clear the screen and forget the key:
   ```powershell
   $made = $null; Clear-Host
   ```

If the server later says `the store refused the key`, tell the Chief AI. Don't make a stronger key. Backblaze says some programs also need the right `listAllBucketNames`; it is added only after a check (ADR 0062 Decision 4).

## Part 3. Test the key (once the backups run, and for every new key)
This is step 9 of `infra/README.md` 8.3. Do steps 1 to 8 there first: then the store holds at least two backups. **Only while the backups hold no family data.** For a replaced key later, do only tests B and C.

**A. A backup is really removed (on the server).**
1. List the backups, and choose the **oldest**:
   ```
   cd /opt/lfh/prod && docker compose run --rm backup status
   ```
2. Remove it. Replace `<ID>` with its 8 characters. It must show no error; step 4 proves that it is gone:
   ```
   cd /opt/lfh/prod && docker compose run --rm --entrypoint sh backup -c 'export RESTIC_REPOSITORY="$BACKUP_STORE" RESTIC_PASSWORD="$BACKUP_PASSWORD" AWS_ACCESS_KEY_ID="$BACKUP_STORE_KEY_ID" AWS_SECRET_ACCESS_KEY="$BACKUP_STORE_KEY"; restic --no-cache forget <ID>'
   ```
3. Run a backup. Its clean-up takes the removed backup's data out and checks the store. It must say `nightly backup: done` and end with `heartbeat: sent`:
   ```
   cd /opt/lfh/prod && docker compose run --rm backup backup nightly
   ```
4. Run step 1 again. The ID you removed must be gone.

**B to D, on your PC.** Use the PowerShell window of Part 2. In a new window, do Part 2 steps 1 to 3 first.

1. Sign in with the **server's key**, not the master key:
   ```powershell
   $server = Connect-Store
   ```
2. On Backblaze's website, upload one harmless text file to the bucket, named exactly `lfh-key-test.txt`, with only the word "test" in it. Then find it. It must print `1`:
   ```powershell
   $test = @(Get-StoreVersions $server $bucket.bucketId 'lfh-key-test.txt'); $test.Count
   ```
3. **Test B: deleting for good.** Must print `refused, as it should be`:
   ```powershell
   Test-Refused $server 'b2_delete_file_version' @{ fileName = $test[0].fileName; fileId = $test[0].fileId }
   ```
4. **Test C: changing the 14 days.** It tries to save the same 14 days, so nothing changes even if it is not refused. Must print `refused, as it should be`:
   ```powershell
   Test-Refused $server 'b2_update_bucket' @{ accountId = $account.accountId; bucketId = $bucket.bucketId; lifecycleRules = @(@{ fileNamePrefix = ''; daysFromHidingToDeleting = 14; daysFromUploadingToHiding = $null }) }
   ```
5. **Test D: recovering a removed file.** First the server's key removes it. Must print `hide`:
   ```powershell
   (Invoke-Store $server 'b2_hide_file' @{ bucketId = $bucket.bucketId; fileName = 'lfh-key-test.txt' }).action
   ```
6. The account brings it back, by deleting only the "hidden" mark:
   ```powershell
   $mark = @(Get-StoreVersions $account $bucket.bucketId 'lfh-key-test.txt')[0]; if ($mark.action -eq 'hide') { $null = Invoke-Store $account 'b2_delete_file_version' @{ fileName = $mark.fileName; fileId = $mark.fileId } } else { 'stop: no hidden mark found' }
   ```
7. Check. Must print `upload`. Also look on the website: the file is there again:
   ```powershell
   @(Get-StoreVersions $account $bucket.bucketId 'lfh-key-test.txt')[0].action
   ```
8. Delete the test file on the website, then close the PowerShell window.
9. Write the date and the results in `RELEASE.md` section 8.

**If test A fails, or B or C is not refused: no family's data goes into the backups**, and the project owner decides what to do (ADR 0062).

## Part 4. The weekly look (every Monday, about 5 minutes)
It starts when the live backups start. It does not go through the server, so it still works if someone broke into it.

1. Type Backblaze's address yourself, or use your own bookmark. Never a link in an email. Sign in.
2. Open **Browse Files**, the backup bucket, then the folder **`snapshots`**. There is one file for each backup.
3. Check three things:
   - **Last night is there.** The newest **Uploaded** time is last night. The backup runs at 02:30 Manila time; the website may show another time zone.
   - **The number is right.** It is the same as last week or higher, or only a little lower. In the first weeks it grows. Later it stays at about 20 to 35.
   - **The other folders are there:** `data`, `index`, `keys`, and the file `config`.
4. Write the date and the number in your own notes, to compare next Monday.
5. **Call the Chief AI the same day if:** last night is missing, the number dropped by more than 7, or a folder is missing or empty. Delete nothing and change no setting: removed backups can be recovered for only 14 days.

It is normal that other files change and are hidden: the clean-up does that every night. A file with a number after its name, such as "(2)", has older or hidden versions.

**What this look can't see:** a few missing or damaged files inside `data`. The nightly check and the monthly restore test are for that.

*To settle on the first Monday, with the Chief AI:* whether the website still lists hidden files in `snapshots`, and how it marks them. If it lists them, only the files that are not hidden count.

## Part 5. If backups were removed (an emergency)
**Call the Chief AI first, the same day.** Do this together; the order matters.

1. On Backblaze's website, **Application Keys**, delete the server's key. Now nobody on the server can remove more. Backups also stop until there is a new key.
2. Change the account's password, and check that two-step sign-in is still yours.
3. Agree on the time from which files were removed wrongly. Choose a little too early rather than too late.
4. On your PC, do Part 2 steps 1 to 3. Then give that time, for example `2027-03-01 00:00`, in your PC's own time:
   ```powershell
   $from = [DateTimeOffset]::new([datetime](Read-Host 'from when')).ToUnixTimeMilliseconds()
   ```
5. Count what would come back. This only reads:
   ```powershell
   $newest = @(Get-StoreVersions $account $bucket.bucketId '' | Group-Object -Property fileName -CaseSensitive | ForEach-Object { $_.Group | Sort-Object -Property uploadTimestamp -Descending | Select-Object -First 1 }); $marks = @($newest | Where-Object { $_.action -eq 'hide' -and $_.uploadTimestamp -ge $from }); $marks.Count
   ```
6. Only when the Chief AI agrees with the number, bring them back. It deletes only the "hidden" marks, never a file:
   ```powershell
   foreach ($mark in $marks) { $null = Invoke-Store $account 'b2_delete_file_version' @{ fileName = $mark.fileName; fileId = $mark.fileId } }; 'done'
   ```
7. Run step 5 again. It must print `0`.
8. **Files that were replaced are not in that count.** The server's key can also upload a bad file under an old name. The Chief AI looks for files with a newer upload after that time.
9. The Chief AI then checks the store and the newest good backup, and decides about the server: one that was broken into is not trusted again. A restore follows `RELEASE.md` section 5.

Files the normal clean-up removed after that time come back too. That does no harm: the next good nightly run removes them again. But data of an erased family may be among them, so that run must not wait.

## Sources (Backblaze's pages, read 2027-01-02)
- Signing in, and the answer's shape: https://www.backblaze.com/apidocs/b2-authorize-account
- Making a key, and that it is shown once: https://www.backblaze.com/apidocs/b2-create-key · what each right allows: https://www.backblaze.com/docs/cloud-storage-application-key-capabilities · the website's three choices: https://www.backblaze.com/docs/cloud-storage-create-and-manage-app-keys
- Deleting one version, and the "unauthorized" answer: https://www.backblaze.com/apidocs/b2-delete-file-version · hiding: https://www.backblaze.com/apidocs/b2-hide-file · listing versions, newest first: https://www.backblaze.com/apidocs/b2-list-file-versions · the bucket's settings: https://www.backblaze.com/apidocs/b2-update-bucket
- The 14-day setting, and the "(2)" count: https://www.backblaze.com/docs/cloud-storage-lifecycle-rules · where to set it: https://www.backblaze.com/docs/cloud-storage-configure-and-manage-lifecycle-rules
- restic, removing one backup: https://restic.readthedocs.io/en/stable/060_forget.html
- **Not stated there, so we find out on the day:** how the website shows hidden files; whether two-step sign-in can use an authenticator app for this kind of account.
