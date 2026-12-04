<?php

namespace Tests\Unit;

use PDO;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\Process;

/**
 * DeployScriptTest stubs docker out, so the php that db_backup hands to the app
 * container never runs there. This runs that same snippet, cut from
 * scripts/deploy.sh, with the host's php on a throwaway database.
 */
class DeployBackupSnippetTest extends TestCase
{
    private string $dir;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir().'/lwtv-backup-'.bin2hex(random_bytes(4));
        mkdir($this->dir);
    }

    protected function tearDown(): void
    {
        (new Process(['rm', '-rf', $this->dir]))->run();
    }

    public function test_backup_keeps_data_but_not_rate_limit_counters(): void
    {
        $db = $this->database(withLimits: true);
        // Left by an earlier run that was killed partway.
        mkdir("{$this->dir}/backups");
        file_put_contents("{$this->dir}/backups/pre-abc123.sqlite.tmp", 'not a database');

        $process = $this->runBackup($db, 'abc123', 5);

        $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
        $this->assertSame([], glob("{$this->dir}/backups/*.tmp"));
        $backup = new PDO("sqlite:{$this->dir}/backups/pre-abc123.sqlite");
        $this->assertSame(['one', 'two'], $backup->query('SELECT name FROM shows ORDER BY id')->fetchAll(PDO::FETCH_COLUMN));
        $this->assertSame(0, (int) $backup->query('SELECT COUNT(*) FROM ratings_limits')->fetchColumn());
        $this->assertSame(0, (int) $backup->query('PRAGMA freelist_count')->fetchColumn(), 'VACUUM leaves no free pages holding old counters.');
        $raw = (string) file_get_contents("{$this->dir}/backups/pre-abc123.sqlite");
        $this->assertStringNotContainsString('votes_per_ip:0123456789abcdef', $raw);

        // The live database is untouched.
        $live = new PDO("sqlite:{$db}");
        $this->assertSame(2, (int) $live->query('SELECT COUNT(*) FROM ratings_limits')->fetchColumn());
    }

    public function test_backup_removes_temporary_copies_left_by_earlier_deploys(): void
    {
        $db = $this->database(withLimits: true);
        // Left by earlier deploys of other versions that were killed partway, with SQLite's side files.
        mkdir("{$this->dir}/backups");
        foreach (['', '-journal', '-wal', '-shm'] as $suffix) {
            file_put_contents("{$this->dir}/backups/pre-other.sqlite.tmp{$suffix}", 'not a database');
        }
        // A finished backup of another version is not a leftover.
        copy($db, "{$this->dir}/backups/pre-other.sqlite");

        $process = $this->runBackup($db, 'abc123', 5);

        $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
        $this->assertSame([], glob("{$this->dir}/backups/*.tmp*"));
        $this->assertFileExists("{$this->dir}/backups/pre-other.sqlite");
        $this->assertFileExists("{$this->dir}/backups/pre-abc123.sqlite");
    }

    public function test_backup_without_the_limits_table_still_works(): void
    {
        $db = $this->database(withLimits: false);

        $process = $this->runBackup($db, 'def456', 5);

        $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
        $backup = new PDO("sqlite:{$this->dir}/backups/pre-def456.sqlite");
        $this->assertSame(2, (int) $backup->query('SELECT COUNT(*) FROM shows')->fetchColumn());
    }

    public function test_failed_clean_leaves_no_backup_behind(): void
    {
        $db = $this->database(withLimits: true);
        // VACUUM INTO copies the trigger, so emptying the copy's counters fails.
        (new PDO("sqlite:{$db}"))->exec('CREATE TRIGGER keep_limits BEFORE DELETE ON ratings_limits BEGIN SELECT RAISE(ABORT, "no"); END');

        $process = $this->runBackup($db, 'abc123', 5);

        $this->assertNotSame(0, $process->getExitCode());
        $this->assertNotSame('', $process->getErrorOutput());
        $this->assertSame([], glob("{$this->dir}/backups/pre-*"));
        $this->assertSame([], glob("{$this->dir}/backups/*.tmp"));
    }

    private function database(bool $withLimits): string
    {
        $file = "{$this->dir}/database.sqlite";
        $pdo = new PDO("sqlite:{$file}");
        $pdo->exec('CREATE TABLE shows (id INTEGER PRIMARY KEY, name TEXT)');
        $pdo->exec("INSERT INTO shows (name) VALUES ('one'), ('two')");
        if ($withLimits) {
            $pdo->exec('CREATE TABLE ratings_limits (key TEXT PRIMARY KEY, value TEXT, expiration INTEGER)');
            $pdo->exec("INSERT INTO ratings_limits VALUES ('votes_per_ip:0123456789abcdef', 'i:3;', 1800003600), ('votes_per_ip:0123456789abcdef:timer', 'i:1800003600;', 1800003600)");
        }

        return $file;
    }

    private function runBackup(string $db, string $sha, int $keep): Process
    {
        $process = new Process([PHP_BINARY, '-r', $this->snippet(), '--', $db, "{$this->dir}/backups", $sha, (string) $keep]);
        $process->run();

        return $process;
    }

    /** The single-quoted php in db_backup, exactly as the shell passes it. */
    private function snippet(): string
    {
        $script = (string) file_get_contents(dirname(__DIR__, 2).'/scripts/deploy.sh');
        $found = preg_match('/^db_backup\(\) \{.*?in_app php -r \'(.*?)\' -- "\$DB_PATH" "\$BACKUP_DIR"/ms', $script, $match);
        $this->assertSame(1, $found, 'db_backup php snippet not found in scripts/deploy.sh');

        return $match[1];
    }
}
