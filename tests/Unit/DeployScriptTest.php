<?php

namespace Tests\Unit;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\Process;

/**
 * scripts/deploy.sh against a throwaway git repo, with docker, curl and flock
 * replaced by stubs on PATH that log each call to $STUB_LOG. Scenario files in
 * $STUB_DIR steer the stubs: `running` (containers up), `build_exit`,
 * `sync_exit`, `health`, `migrations` / `migrations.after`, `no_db`,
 * `curl_up`, `curl_shows`, `curl_304`.
 */
class DeployScriptTest extends TestCase
{
    private string $root;

    private string $work;

    private string $checkout;

    private string $stubs;

    private string $log;

    protected function setUp(): void
    {
        $this->root = sys_get_temp_dir().'/lwtv-deploy-'.bin2hex(random_bytes(4));
        $this->work = $this->root.'/work';
        $this->checkout = $this->root.'/checkout';
        $this->stubs = $this->root.'/stubs';
        $this->log = $this->root.'/stub.log';
        mkdir($this->root);
        mkdir($this->stubs);
        mkdir($this->root.'/bin');
        touch($this->log);

        $this->git($this->root, 'init', '--quiet', '--bare', '--initial-branch=production', 'origin.git');
        $this->git($this->root, 'clone', '--quiet', 'origin.git', 'work');
        mkdir($this->work.'/scripts');
        mkdir($this->work.'/database/migrations', 0777, true);
        copy(dirname(__DIR__, 2).'/scripts/deploy.sh', $this->work.'/scripts/deploy.sh');
        file_put_contents($this->work.'/compose.yaml', "services: {}\n");
        file_put_contents($this->work.'/.gitignore', ".env\n/database/data/\n");
        foreach (['0001_create_users', '0002_create_shows', '0003_create_snapshots'] as $migration) {
            touch($this->work."/database/migrations/{$migration}.php");
        }
        $this->commit('initial');
        $this->git($this->root, 'clone', '--quiet', '--branch=production', 'origin.git', 'checkout');

        // The stack is running the initial commit, with three migrations applied.
        touch($this->stubs.'/running');
        $this->scenario('migrations', "0001_create_users\n0002_create_shows\n0003_create_snapshots\n");

        $this->writeStubs();
    }

    protected function tearDown(): void
    {
        (new Process(['rm', '-rf', $this->root]))->run();
    }

    // --- Task 1: request checks -------------------------------------------------------

    /** @return array<string, array{string}> */
    public static function badRequests(): array
    {
        $sha = str_repeat('a', 40);

        return [
            'empty' => [''],
            'rollback' => ['rollback'],
            'short sha' => ['deploy abc'],
            'command substitution' => ['deploy $(id)'],
            'chained command' => ["deploy {$sha}; rm -rf /"],
            'uppercase sha' => ['deploy '.strtoupper($sha)],
            'force flag' => ["deploy {$sha} --force-sha"],
            'internal subcommand' => ["__continue {$sha}"],
            'trailing newline command' => ["deploy {$sha}\nid"],
        ];
    }

    #[DataProvider('badRequests')]
    public function test_ssh_rejects_bad_requests(string $request): void
    {
        $process = $this->deploy(['--ssh'], ['SSH_ORIGINAL_COMMAND' => $request]);

        $this->assertSame(2, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('refused', $process->getOutput());
        $this->assertNoDockerCalls();
    }

    public function test_ssh_rejects_non_tip_sha(): void
    {
        $old = $this->head();
        $this->commit('newer', ['README.md' => "newer\n"]);

        $process = $this->ssh($old);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('superseded', $process->getOutput());
        $this->assertNoDockerCalls();
    }

    public function test_dirty_tree_refuses(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        file_put_contents($this->checkout.'/stray.txt', "local edit\n");

        $process = $this->ssh($sha);

        $this->assertSame(2, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('working tree is not clean', $process->getOutput());
        $this->assertNoDockerCalls();
    }

    public function test_holds_lock(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $this->ssh($sha);

        $lines = $this->logLines();
        $this->assertNotEmpty($lines);
        $this->assertStringStartsWith('flock ', $lines[0]);
    }

    public function test_busy_lock_refuses(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('flock_exit', '1');

        $process = $this->ssh($sha);

        $this->assertSame(2, $process->getExitCode());
        $this->assertStringContainsString('another deploy is running', $process->getOutput());
        $this->assertNoDockerCalls();
    }

    // --- Task 2: the deploy path ------------------------------------------------------

    public function test_deploy_runs_steps_in_order(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $process = $this->ssh($sha);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertLogOrder([
            'compose -f compose.yaml build',
            'VACUUM INTO',
            'compose -f compose.yaml up -d',
            'exec -T -u www-data app php artisan migrate --force',
            'exec -T -u www-data app php artisan lwtv:sync',
            'http://127.0.0.1:8069/up',
            'http://127.0.0.1:8069/api/shows',
            'If-None-Match: "abc"',
        ]);
        $this->assertSame($sha, $this->state('current'));
        $this->assertSame($sha, $this->checkoutHead());
    }

    public function test_every_compose_call_uses_production_file(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $this->ssh($sha);

        $compose = array_filter($this->logLines(), fn ($l) => str_starts_with($l, 'docker compose'));
        $this->assertNotEmpty($compose);
        foreach ($compose as $line) {
            $this->assertStringStartsWith('docker compose -f compose.yaml ', $line);
        }
    }

    public function test_database_commands_run_as_www_data(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $this->ssh($sha);

        $db = array_filter(
            $this->logLines(),
            fn ($l) => preg_match('/ (exec|run) /', $l) && preg_match('/artisan|VACUUM|sqlite|migration/', $l),
        );
        $this->assertNotEmpty($db);
        foreach ($db as $line) {
            $this->assertStringContainsString('-u www-data', $line);
        }
    }

    public function test_run_always_overrides_the_entrypoint(): void
    {
        unlink($this->stubs.'/running');
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $this->ssh($sha);

        $runs = array_filter($this->logLines(), fn ($l) => str_contains($l, ' run '));
        $this->assertNotEmpty($runs);
        foreach ($runs as $line) {
            $this->assertStringContainsString('--entrypoint', $line);
        }
    }

    public function test_reexecs_target_commit_copy(): void
    {
        $script = file_get_contents($this->work.'/scripts/deploy.sh');
        $marked = str_replace('# __continue starts here', 'echo NEW-COPY', $script, $count);
        $this->assertSame(1, $count, 'deploy.sh needs a "# __continue starts here" marker');
        $sha = $this->commit('new script', ['scripts/deploy.sh' => $marked]);

        $process = $this->ssh($sha);

        $this->assertStringContainsString('NEW-COPY', $process->getOutput());
    }

    public function test_tags_previous_from_running_containers(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $this->ssh($sha);

        $this->assertLogOrder([
            'tag sha256:img-cid-app lwtv-pwa-app:pending',
            'tag sha256:img-cid-web lwtv-pwa-web:pending',
            'compose -f compose.yaml build',
            'tag lwtv-pwa-app:pending lwtv-pwa-app:previous',
            'tag lwtv-pwa-web:pending lwtv-pwa-web:previous',
            'compose -f compose.yaml up -d',
        ]);
    }

    public function test_failed_build_restores_latest_tags(): void
    {
        $before = $this->head();
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('build_exit', '1');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertLogContains('tag lwtv-pwa-app:pending lwtv-pwa-app:latest');
        $this->assertLogContains('tag lwtv-pwa-web:pending lwtv-pwa-web:latest');
        $this->assertLogLacks(' up -d');
        $this->assertSame($before, $this->checkoutHead());
    }

    public function test_same_sha_runs_only_sync_and_smoke(): void
    {
        $sha = $this->head();
        $this->ssh($this->commit('next', ['README.md' => "next\n"]));
        $sha = $this->head();
        file_put_contents($this->log, '');

        $process = $this->ssh($sha);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertLogContains('lwtv:sync');
        $this->assertLogContains('/api/shows');
        foreach ([' build', ' tag ', 'VACUUM', ' up -d', ' stop'] as $absent) {
            $this->assertLogLacks($absent);
        }
    }

    public function test_same_sha_red_smoke_does_not_roll_back(): void
    {
        $this->ssh($this->commit('next', ['README.md' => "next\n"]));
        $sha = $this->head();
        file_put_contents($this->log, '');
        $this->scenario('curl_shows', '503');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertLogLacks(' tag ');
        $this->assertLogLacks(' stop');
        $this->assertSame($sha, $this->state('current'));
    }

    public function test_sync_failure_alone_does_not_fail(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('sync_exit', '1');

        $process = $this->ssh($sha);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('sync failed', $process->getOutput());
    }

    public function test_smoke_needs_304(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('curl_304', '200');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('rolling back', $process->getOutput());
    }

    public function test_unhealthy_times_out(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('health', 'starting');

        $started = microtime(true);
        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('not healthy', $process->getOutput());
        $this->assertLessThan(20, microtime(true) - $started);
    }

    public function test_backup_skipped_without_database(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('no_db', '1');

        $process = $this->ssh($sha);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertLogLacks('VACUUM');
    }

    public function test_reads_app_port_from_env(): void
    {
        file_put_contents($this->checkout.'/.env', "APP_PORT=9123\n");
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $this->ssh($sha);

        $this->assertLogContains('http://127.0.0.1:9123/up');
    }

    // --- Task 3: rollback -------------------------------------------------------------

    public function test_rollback_restores_db_when_migrations_grew(): void
    {
        $before = $this->head();
        $sha = $this->commit('migration', ['database/migrations/0004_add_ratings.php' => "<?php\n"]);
        $this->scenario('migrations.after', "0001_create_users\n0002_create_shows\n0003_create_snapshots\n0004_add_ratings\n");
        $this->scenario('curl_shows', '500');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertLogOrder([
            'stop app web scheduler',
            "pre-{$sha}.sqlite",
            'tag lwtv-pwa-app:previous lwtv-pwa-app:latest',
            'up -d --no-build',
        ]);
        $restore = $this->logLine("pre-{$sha}.sqlite\" ");
        $this->assertStringContainsString('-u www-data', $restore);
        $this->assertStringContainsString('--entrypoint sh', $restore);
        $this->assertStringContainsString('-wal', $restore);
        $this->assertSame($before, $this->checkoutHead());
        $this->assertSame($before, $this->state('current'));
    }

    public function test_rollback_without_new_migrations_keeps_database(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('curl_shows', '500');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertLogContains('up -d --no-build');
        $this->assertLogLacks('database.sqlite-wal');
    }

    public function test_first_deploy_failure_stops_stack(): void
    {
        unlink($this->stubs.'/running');
        $this->scenario('no_db', '1');
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('curl_shows', '503');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('nothing to roll back to', $process->getOutput());
        $this->assertLogContains('compose -f compose.yaml stop');
        $this->assertLogLacks(' tag ');
        $this->assertSame($sha, $this->checkoutHead());
    }

    public function test_manual_rollback_command(): void
    {
        $before = $this->head();
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->assertSame(0, $this->ssh($sha)->getExitCode());
        file_put_contents($this->log, '');

        $process = $this->deploy(['rollback']);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertLogContains('tag lwtv-pwa-app:previous lwtv-pwa-app:latest');
        $this->assertSame($before, $this->checkoutHead());
        $this->assertSame($before, $this->state('current'));
        $this->assertSame('', $this->state('previous'));
    }

    public function test_manual_rollback_without_previous_refuses(): void
    {
        $process = $this->deploy(['rollback']);

        $this->assertSame(2, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('nothing to roll back to', $process->getOutput());
        $this->assertNoDockerCalls();
    }

    public function test_force_sha_refuses_older_schema(): void
    {
        $old = $this->head();
        $new = $this->commit('migration', ['database/migrations/0004_add_ratings.php' => "<?php\n"]);
        $this->scenario('migrations.after', "0001_create_users\n0002_create_shows\n0003_create_snapshots\n0004_add_ratings\n");
        $this->assertSame(0, $this->ssh($new)->getExitCode());
        file_put_contents($this->log, '');

        $process = $this->deploy(['deploy', $old, '--force-sha']);

        $this->assertSame(2, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('0004_add_ratings', $process->getOutput());
        $this->assertLogLacks(' build');
        $this->assertSame($new, $this->checkoutHead());
    }

    public function test_force_sha_deploys_older_commit_with_known_schema(): void
    {
        $old = $this->head();
        $this->commit('docs', ['README.md' => "newer\n"]);

        $process = $this->deploy(['deploy', $old, '--force-sha']);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertSame($old, $this->state('current'));
    }

    public function test_manual_deploy_defaults_to_tip(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);

        $process = $this->deploy(['deploy']);

        $this->assertSame(0, $process->getExitCode(), $process->getOutput());
        $this->assertSame($sha, $this->state('current'));
    }

    // --- Final review fixes -----------------------------------------------------------

    public function test_ssh_deploy_survives_a_dropped_connection(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('build_sleep', '2');

        // sshd closing the channel: the reader goes away after the first byte, so the
        // next write to the session's stdout gets SIGPIPE. PHP ignores SIGPIPE and
        // children inherit that, but sshd's children get the default, so perl resets it.
        $front = new Process(
            ['perl', '-e', '$SIG{PIPE} = "DEFAULT"; exec @ARGV or die',
                'bash', '-c', 'bash "$0" --ssh 9>&- | head -c 1 >/dev/null', $this->checkout.'/scripts/deploy.sh'],
            env: $this->process(['--ssh'], ['SSH_ORIGINAL_COMMAND' => "deploy {$sha}"])->getEnv(),
            timeout: 60,
        );
        $front->run();

        $this->assertTrue(
            $this->waitFor(fn () => $this->state('current') === $sha, 20),
            "The deploy stopped with the connection:\n".file_get_contents($this->log),
        );
    }

    public function test_launcher_survives_a_rollback_to_a_commit_without_the_script(): void
    {
        // A stack set up by hand, on a commit from before scripts/deploy.sh existed.
        $script = file_get_contents($this->work.'/scripts/deploy.sh');
        $this->git($this->work, 'rm', '--quiet', 'scripts/deploy.sh');
        $old = $this->commit('before the script');
        $this->git($this->checkout, 'pull', '--quiet', '--ff-only');
        $new = $this->commit('add the script', ['scripts/deploy.sh' => $script]);

        $install = $this->deploy(['install'], [], $this->work.'/scripts/deploy.sh');
        $this->assertSame(0, $install->getExitCode(), $install->getOutput());
        $this->assertFileExists($this->launcher());

        $this->scenario('curl_shows', '500');
        $failed = $this->deploy(['--ssh'], ['SSH_ORIGINAL_COMMAND' => "deploy {$new}", 'DEPLOY_DIR' => false], $this->launcher());
        $this->assertSame(1, $failed->getExitCode(), $failed->getOutput());
        $this->assertSame($old, $this->checkoutHead());
        $this->assertFileDoesNotExist($this->checkout.'/scripts/deploy.sh');
        $this->assertFileExists($this->launcher());

        unlink($this->stubs.'/curl_shows');
        $retry = $this->deploy(['--ssh'], ['SSH_ORIGINAL_COMMAND' => "deploy {$new}", 'DEPLOY_DIR' => false], $this->launcher());
        $this->assertSame(0, $retry->getExitCode(), $retry->getOutput());
        $this->assertSame($new, $this->state('current'));
        $this->assertSame($script, file_get_contents($this->launcher()));
    }

    public function test_failed_build_keeps_the_rollback_target(): void
    {
        $a = $this->head();
        $this->assertSame(0, $this->ssh($this->commit('b', ['README.md' => "b\n"]))->getExitCode());
        $c = $this->commit('c', ['README.md' => "c\n"]);
        $this->scenario('build_exit', '1');
        file_put_contents($this->log, '');

        $this->assertSame(1, $this->ssh($c)->getExitCode());
        $this->assertLogLacks('lwtv-pwa-app:previous');
        $this->assertSame($a, $this->state('previous'));

        $rollback = $this->deploy(['rollback']);
        $this->assertSame(0, $rollback->getExitCode(), $rollback->getOutput());
        $this->assertSame($a, $this->checkoutHead());
    }

    public function test_db_probe_failure_refuses_before_anything_changes(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('probe_fail', '1');

        $process = $this->ssh($sha);

        $this->assertSame(2, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString("couldn't", $process->getOutput());
        $this->assertLogLacks(' build');
        $this->assertLogLacks(' tag ');
    }

    public function test_rollback_restores_when_migrations_are_unreadable(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('migrations_fail.after', '1');
        $this->scenario('curl_shows', '500');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertLogContains("pre-{$sha}.sqlite\" ");
    }

    public function test_missing_backup_leaves_the_new_version_running(): void
    {
        $sha = $this->commit('migration', ['database/migrations/0004_add_ratings.php' => "<?php\n"]);
        $this->scenario('migrations.after', "0001_create_users\n0002_create_shows\n0003_create_snapshots\n0004_add_ratings\n");
        $this->scenario('curl_shows', '500');
        $this->scenario('no_backup', '1');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString('backup', $process->getOutput());
        $this->assertLogLacks(' stop');
        $this->assertSame($sha, $this->checkoutHead());
    }

    public function test_rollback_stops_when_a_step_fails(): void
    {
        $sha = $this->commit('next', ['README.md' => "next\n"]);
        $this->scenario('curl_shows', '500');
        $this->scenario('retag_fail', '1');

        $process = $this->ssh($sha);

        $this->assertSame(1, $process->getExitCode(), $process->getOutput());
        $this->assertStringContainsString("couldn't retag", $process->getOutput());
        $this->assertStringNotContainsString('rolled back to', $process->getOutput());
        $this->assertLogLacks('up -d --no-build');
    }

    public function test_continue_needs_the_lock(): void
    {
        $process = $this->deploy(['__continue', $this->checkoutHead()]);

        $this->assertSame(2, $process->getExitCode(), $process->getOutput());
        $this->assertNoDockerCalls();
    }

    // --- Harness ----------------------------------------------------------------------

    /**
     * @param  list<string>  $args
     * @param  array<string, string>  $env
     */
    private function deploy(array $args, array $env = [], ?string $script = null): Process
    {
        $process = $this->process($args, $env, $script);
        $process->run();

        return $process;
    }

    /**
     * @param  list<string>  $args
     * @param  array<string, string|false>  $env  false unsets a variable
     */
    private function process(array $args, array $env = [], ?string $script = null): Process
    {
        // deploy.sh treats an open fd 9 as "a deploy holds the lock". PHP can leak its own
        // files to children (Local's PHP prepends a bootstrap that lands on fd 9 under
        // `php artisan test`), so close it, as sshd does, before the script starts.
        return new Process(
            ['bash', '-c', 'exec bash "$0" "$@" 9>&-', $script ?? $this->checkout.'/scripts/deploy.sh', ...$args],
            env: $env + [
                'PATH' => $this->root.'/bin:'.getenv('PATH'),
                'DEPLOY_DIR' => $this->checkout,
                'DEPLOY_HEALTH_TIMEOUT' => '2',
                'DEPLOY_HEALTH_INTERVAL' => '0.1',
                'DEPLOY_FOLLOW_INTERVAL' => '0.1',
                'STUB_DIR' => $this->stubs,
                'STUB_LOG' => $this->log,
                'SSH_ORIGINAL_COMMAND' => $env['SSH_ORIGINAL_COMMAND'] ?? '',
            ] + $this->gitEnv(),
            timeout: 60,
        );
    }

    private function launcher(): string
    {
        return $this->checkout.'/.git/lwtv-deploy/deploy.sh';
    }

    private function waitFor(callable $condition, float $seconds): bool
    {
        $until = microtime(true) + $seconds;
        while (microtime(true) < $until) {
            if ($condition()) {
                return true;
            }
            usleep(100_000);
        }

        return (bool) $condition();
    }

    private function ssh(string $sha): Process
    {
        return $this->deploy(['--ssh'], ['SSH_ORIGINAL_COMMAND' => "deploy {$sha}"]);
    }

    /** @param array<string, string> $files */
    private function commit(string $message, array $files = []): string
    {
        foreach ($files as $path => $contents) {
            @mkdir(dirname($this->work.'/'.$path), 0777, true);
            file_put_contents($this->work.'/'.$path, $contents);
        }
        $this->git($this->work, 'add', '-A');
        $this->git($this->work, 'commit', '--quiet', '-m', $message);
        $this->git($this->work, 'push', '--quiet', 'origin', 'HEAD:production');

        return $this->head();
    }

    private function head(): string
    {
        return trim($this->git($this->work, 'rev-parse', 'HEAD'));
    }

    private function checkoutHead(): string
    {
        return trim($this->git($this->checkout, 'rev-parse', 'HEAD'));
    }

    private function git(string $cwd, string ...$args): string
    {
        $process = new Process(['git', ...$args], $cwd, $this->gitEnv());
        $process->mustRun();

        return $process->getOutput();
    }

    /** @return array<string, string> */
    private function gitEnv(): array
    {
        return [
            'GIT_AUTHOR_NAME' => 'Test', 'GIT_AUTHOR_EMAIL' => 'test@example.test',
            'GIT_COMMITTER_NAME' => 'Test', 'GIT_COMMITTER_EMAIL' => 'test@example.test',
            'GIT_CONFIG_GLOBAL' => '/dev/null', 'GIT_CONFIG_NOSYSTEM' => '1',
        ];
    }

    private function scenario(string $name, string $contents): void
    {
        file_put_contents($this->stubs.'/'.$name, $contents);
    }

    private function state(string $key): ?string
    {
        $file = $this->checkout.'/.git/lwtv-deploy/state';
        if (! is_file($file)) {
            return null;
        }
        $value = null;
        foreach (file($file, FILE_IGNORE_NEW_LINES) as $line) {
            if (str_starts_with($line, $key.'=')) {
                $value = substr($line, strlen($key) + 1);
            }
        }

        return $value;
    }

    /** @return list<string> */
    private function logLines(): array
    {
        return file($this->log, FILE_IGNORE_NEW_LINES);
    }

    private function logLine(string $needle): string
    {
        foreach ($this->logLines() as $line) {
            if (str_contains($line, $needle)) {
                $this->addToAssertionCount(1);

                return $line;
            }
        }
        $this->fail("No stub call contains {$needle}:\n".implode("\n", $this->logLines()));
    }

    private function assertLogContains(string $needle): void
    {
        $this->logLine($needle);
    }

    private function assertLogLacks(string $needle): void
    {
        foreach ($this->logLines() as $line) {
            $this->assertStringNotContainsString($needle, $line, "Unexpected stub call: {$line}");
        }
    }

    private function assertNoDockerCalls(): void
    {
        $this->assertLogLacks('docker ');
    }

    /** @param list<string> $needles */
    private function assertLogOrder(array $needles): void
    {
        $lines = $this->logLines();
        $at = -1;
        foreach ($needles as $needle) {
            $found = null;
            foreach ($lines as $i => $line) {
                if ($i > $at && str_contains($line, $needle)) {
                    $found = $i;
                    break;
                }
            }
            $this->assertNotNull($found, "Expected {$needle} after line {$at}:\n".implode("\n", $lines));
            $at = $found;
        }
    }

    private function writeStubs(): void
    {
        $docker = <<<'SH'
#!/usr/bin/env bash
# One line per call, even when an argument (inline PHP) spans several.
printf 'docker %s\n' "$(printf '%s ' "$@" | tr '\n' ' ')" >> "$STUB_LOG"
d="$STUB_DIR"
val() { cat "$d/$1" 2>/dev/null || printf '%s' "$2"; }
args=" $* "
case "$args" in
  *" ps -q "*) [ -f "$d/running" ] && printf 'cid-%s\n' "${@: -1}"; exit 0 ;;
  *"{{.Image}}"*) printf 'sha256:img-%s\n' "${@: -1}"; exit 0 ;;
  *"{{.State.Health.Status}}"*) val health healthy; echo; exit 0 ;;
  *" image inspect "*) exit 0 ;;
  *" tag lwtv-pwa-app:previous lwtv-pwa-app:latest "*) [ -f "$d/retag_fail" ] && exit 1; exit 0 ;;
  *" build "*) sleep "$(val build_sleep 0)"; exit "$(val build_exit 0)" ;;
  *" up -d "*)
    touch "$d/running"
    [ -f "$d/migrations.after" ] && cp "$d/migrations.after" "$d/migrations"
    [ -f "$d/migrations_fail.after" ] && touch "$d/migrations_fail"
    exit 0 ;;
  *" stop "*) rm -f "$d/running"; exit 0 ;;
  *"SELECT migration"*) [ -f "$d/migrations_fail" ] && exit 1; cat "$d/migrations" 2>/dev/null; exit 0 ;;
  *"if [ -f"*)
    [ -f "$d/probe_fail" ] && exit 1
    case "${@: -1}" in
      *backups/pre-*) missing=no_backup ;;
      *) missing=no_db ;;
    esac
    if [ -f "$d/$missing" ]; then echo no; else echo yes; fi
    exit 0 ;;
  *"lwtv:sync"*) exit "$(val sync_exit 0)" ;;
  *) exit 0 ;;
esac
SH;
        $curl = <<<'SH'
#!/usr/bin/env bash
printf 'curl %s\n' "$*" >> "$STUB_LOG"
d="$STUB_DIR"
val() { cat "$d/$1" 2>/dev/null || printf '%s' "$2"; }
args=" $* "
case "$args" in
  *"/up "*) printf '%s' "$(val curl_up 200)" ;;
  *"If-None-Match"*) printf '%s' "$(val curl_304 304)" ;;
  *"/api/shows "*) c="$(val curl_shows 200)"; printf 'HTTP/1.1 %s OK\r\netag: "abc"\r\n\r\n%s' "$c" "$c" ;;
esac
SH;
        $flock = <<<'SH'
#!/usr/bin/env bash
printf 'flock %s\n' "$*" >> "$STUB_LOG"
exit "$(cat "$STUB_DIR/flock_exit" 2>/dev/null || echo 0)"
SH;
        foreach (['docker' => $docker, 'curl' => $curl, 'flock' => $flock] as $name => $body) {
            file_put_contents($this->root.'/bin/'.$name, $body."\n");
            chmod($this->root.'/bin/'.$name, 0755);
        }
    }
}
