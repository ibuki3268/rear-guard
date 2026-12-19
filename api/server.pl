#!/usr/bin/perl
use strict;
use warnings;
use utf8;
use IO::Socket::INET;
use IO::Select;
use JSON::PP;
use B ();
use FindBin qw($Bin);
use Time::HiRes qw(time);

my $root = $Bin;
$root =~ s/[\\\/]api$//;
my $port = $ENV{PORT} // 3000;
my $max_header_bytes = 8192;
my $max_request_body_bytes = 4096;
my $request_timeout_sec = 5;
my %allowed_events = map { $_ => 1 } qw(
    exhibit:touched exhibit:settled mode:changed anger:changed broadcast
);
my %allowed_exhibits = map { $_ => 1 } qw(vase statue aquarium painting dino);

my $json = JSON::PP->new->utf8->canonical;

sub is_json_string {
    return 0 unless defined $_[0] && !ref($_[0]);
    return (B::svref_2object(\$_[0])->FLAGS & B::SVp_POK()) != 0;
}

sub is_json_integer {
    return 0 unless defined $_[0] && !ref($_[0]);
    return 0 unless B::svref_2object(\$_[0])->FLAGS & B::SVp_IOK();
    my $copy = $_[0]; # 元の値に正規表現をかけると文字列の印が付き、JSON で "0" と出ることがある
    return $copy =~ /\A\d+\z/;
}

sub read_json_file {
    my ($path) = @_;
    open my $fh, '<:raw', $path or die "Cannot read $path: $!\n";
    local $/;
    my $text = <$fh>;
    close $fh;
    my $value = eval { $json->decode($text) };
    die "Invalid JSON in $path: $@\n" if $@;
    return $value;
}

my $lines = read_json_file("$root/api/data/lines.json");
die "api/data/lines.json must contain an array\n" unless ref($lines) eq 'ARRAY';
my %allowed_line_tags = map { $_ => 1 } ('common', keys %allowed_exhibits);
for my $line (@$lines) {
    die "Invalid line entry in api/data/lines.json\n"
        unless ref($line) eq 'HASH'
            && is_json_string($line->{tag})
            && length($line->{tag})
            && $allowed_line_tags{$line->{tag}}
            && is_json_integer($line->{anger})
            && $line->{anger} <= 3
            && is_json_string($line->{text})
            && length($line->{text});
}

my $specimens = read_json_file("$root/api/data/specimen.json");
die "api/data/specimen.json must contain an array\n" unless ref($specimens) eq 'ARRAY';
die "api/data/specimen.json must not be empty\n" unless @$specimens;
for my $specimen (@$specimens) {
    die "Invalid specimen entry in api/data/specimen.json\n"
        unless ref($specimen) eq 'HASH'
            && is_json_string($specimen->{name})
            && length($specimen->{name})
            && is_json_string($specimen->{scientificName})
            && length($specimen->{scientificName})
            && is_json_string($specimen->{features})
            && length($specimen->{features})
            && is_json_string($specimen->{diet})
            && length($specimen->{diet})
            && is_json_integer($specimen->{danger});
}

sub error_body {
    my ($code, $message) = @_;
    return $json->encode({
        error => {
            code => $code,
            message => $message,
        },
    });
}

sub send_response {
    my ($client, $status, $headers, $body) = @_;
    $body = '' unless defined $body;
    my $reason = {
        200 => 'OK',
        404 => 'Not Found',
        400 => 'Bad Request',
        408 => 'Request Timeout',
        405 => 'Method Not Allowed',
        413 => 'Payload Too Large',
        503 => 'Service Unavailable',
        500 => 'Internal Server Error',
    }->{$status} // 'Response';
    my $length = length($body);
    my @lines = (
        "HTTP/1.1 $status $reason",
        "Content-Length: $length",
        "Connection: close",
    );
    push @lines, @$headers if $headers;
    print {$client} join("\r\n", @lines) . "\r\n\r\n" . $body;
}

sub json_response {
    my ($client, $status, $body) = @_;
    send_response($client, $status, ['Content-Type: application/json; charset=utf-8'], $json->encode($body));
}

sub api_error {
    my ($client, $status, $code, $message) = @_;
    send_response(
        $client,
        $status,
        ['Content-Type: application/json; charset=utf-8'],
        error_body($code, $message),
    );
}

sub serve_static {
    my ($client, $path) = @_;
    $path =~ s/\?.*$//;
    $path = '/' unless length $path;
    $path =~ s/%([0-9A-Fa-f]{2})/chr(hex($1))/eg;
    return 0 if $path =~ /[\\:]/;
    my @parts = grep { length && $_ ne '.' } split '/', $path;
    return 0 if grep { $_ eq '..' } @parts;

    my $relative = @parts ? join('/', @parts) : 'index.html';
    my $file = "$root/dist/$relative";
    if (!-f $file && $relative !~ /\.[^\/]+$/) {
        $file = "$root/dist/index.html";
    }
    return 0 unless -f $file;

    open my $fh, '<:raw', $file or return 0;
    local $/;
    my $body = <$fh>;
    close $fh;
    my $type = 'application/octet-stream';
    $type = 'text/html; charset=utf-8' if $file =~ /\.html?\z/i;
    $type = 'text/javascript; charset=utf-8' if $file =~ /\.js\z/i;
    $type = 'text/css; charset=utf-8' if $file =~ /\.css\z/i;
    $type = 'application/json; charset=utf-8' if $file =~ /\.json\z/i;
    $type = 'image/svg+xml' if $file =~ /\.svg\z/i;
    $type = 'image/png' if $file =~ /\.png\z/i;
    $type = 'image/jpeg' if $file =~ /\.jpe?g\z/i;
    $type = 'model/gltf+json' if $file =~ /\.gltf\z/i;
    send_response($client, 200, ["Content-Type: $type"], $body);
    return 1;
}

my $server = IO::Socket::INET->new(
    LocalAddr => '0.0.0.0',
    LocalPort => $port,
    Listen => 10,
    Proto => 'tcp',
    ReuseAddr => 1,
) or die "Cannot listen on port $port: $!\n";

$| = 1; # コンテナでは標準出力が端末でないため、ログをすぐ出す
print "rear-guard API listening on http://0.0.0.0:$port\n";

$SIG{CHLD} = 'IGNORE';
CLIENT: while (my $client = $server->accept) {
    my $pid = fork();
    if (!defined $pid) {
        api_error($client, 503, 'SERVER_BUSY', 'Could not accept request');
        close $client;
        next CLIENT;
    }
    if ($pid) {
        close $client;
        next CLIENT;
    }

    close $server;
    $client->autoflush(1);
    my $selector = IO::Select->new($client);
    my $read_deadline = time() + $request_timeout_sec;
    my $packet = '';
    my $header_end = -1;
    while (($header_end = index($packet, "\r\n\r\n")) < 0) {
        my $remaining = $read_deadline - time();
        if ($remaining <= 0 || !$selector->can_read($remaining)) {
            api_error($client, 408, 'REQUEST_TIMEOUT', 'Timed out reading request headers');
            close $client;
            exit 0;
        }
        my $chunk = '';
        my $read = sysread($client, $chunk, 1024);
        if (!defined($read) || $read == 0) {
            close $client;
            exit 0;
        }
        $packet .= $chunk;
        if (length($packet) > $max_header_bytes && index($packet, "\r\n\r\n") < 0) {
            api_error($client, 413, 'HEADERS_TOO_LARGE', 'Request headers are too large');
            close $client;
            exit 0;
        }
    }
    if ($header_end > $max_header_bytes) {
        api_error($client, 413, 'HEADERS_TOO_LARGE', 'Request headers are too large');
        close $client;
        exit 0;
    }
    my $head = substr($packet, 0, $header_end);
    my $body = substr($packet, $header_end + 4);
    my @request_lines = split /\r\n/, $head;
    my $request_line = shift @request_lines;
    unless (defined $request_line) {
        close $client;
        exit 0;
    }
    my ($method, $target) = split /\s+/, $request_line;
    my %headers;
    for my $header (@request_lines) {
        if ($header =~ /\A([^:]+):\s*(.*)\z/) {
            $headers{lc($1)} = $2;
        }
    }

    my ($path, $query) = split /\?/, $target, 2;
    my %params;
    if (defined $query) {
        for my $pair (split /&/, $query) {
            my ($key, $value) = split /=/, $pair, 2;
            $value //= '';
            $key =~ s/\+/ /g;
            $value =~ s/\+/ /g;
            $key =~ s/%([0-9A-Fa-f]{2})/chr(hex($1))/eg;
            $value =~ s/%([0-9A-Fa-f]{2})/chr(hex($1))/eg;
            $params{$key} = $value;
        }
    }

    if ($path eq '/api/v1/health') {
        if ($method ne 'GET') {
            api_error($client, 405, 'METHOD_NOT_ALLOWED', 'GET is required');
        } else {
            json_response($client, 200, { ok => JSON::PP::true });
        }
    } elsif ($path eq '/api/v1/lines') {
        if ($method ne 'GET') {
            api_error($client, 405, 'METHOD_NOT_ALLOWED', 'GET is required');
        } else {
            my @matched = @$lines;
            if (defined $params{tag} && $params{tag} ne '') {
                @matched = grep { $_->{tag} eq $params{tag} } @matched;
            }
            json_response($client, 200, \@matched);
        }
    } elsif ($path eq '/api/v1/specimen') {
        if ($method ne 'GET') {
            api_error($client, 405, 'METHOD_NOT_ALLOWED', 'GET is required');
        } elsif (exists $params{seed}
            && ($params{seed} !~ /\A\d+\z/
                || length($params{seed}) > 10
                || (length($params{seed}) == 10 && $params{seed} gt '4294967295'))) {
            api_error($client, 400, 'INVALID_SEED', 'seed must be an unsigned 32-bit integer');
        } else {
            my $seed = exists $params{seed} ? int($params{seed}) : 12345;
            my $selected = $specimens->[$seed % scalar @$specimens];
            json_response($client, 200, $selected);
        }
    } elsif ($path eq '/api/v1/log') {
        if ($method ne 'POST') {
            api_error($client, 405, 'METHOD_NOT_ALLOWED', 'POST is required');
        } else {
            my $length = $headers{'content-length'};
            if (!defined($length) || $length !~ /\A\d+\z/) {
                api_error($client, 400, 'INVALID_LENGTH', 'A valid Content-Length is required');
            } elsif ($length > $max_request_body_bytes) {
                api_error($client, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
            } elsif (length($body) > $length) {
                api_error($client, 400, 'INVALID_LENGTH', 'Request body exceeds Content-Length');
            } else {
                while (length($body) < $length) {
                    my $remaining = $read_deadline - time();
                    if ($remaining <= 0 || !$selector->can_read($remaining)) {
                        last;
                    }
                    my $chunk = '';
                    my $read = sysread($client, $chunk, $length - length($body));
                    last unless defined($read) && $read > 0;
                    $body .= $chunk;
                }
                if (length($body) < $length) {
                    api_error($client, 408, 'REQUEST_TIMEOUT', 'Timed out reading request body');
                } else {
                    my $input = eval { $json->decode($body) };
                    if ($@ || ref($input) ne 'HASH') {
                        api_error($client, 400, 'INVALID_JSON', 'Request body must be JSON');
                    } elsif (!defined $input->{event}
                        || ref($input->{event})
                        || !$allowed_events{$input->{event}}
                        || !defined $input->{anger}
                        || ref($input->{anger})
                        || $input->{anger} !~ /\A[0-3]\z/
                        || !defined $input->{elapsed_ms}
                        || ref($input->{elapsed_ms})
                        || $input->{elapsed_ms} !~ /\A\d+\z/) {
                        api_error($client, 400, 'INVALID_LOG', 'event, anger, and elapsed_ms are required');
                    } else {
                        my $allowed_exhibit = !defined $input->{exhibit}
                            || (!ref($input->{exhibit}) && $allowed_exhibits{$input->{exhibit}});
                        my $requires_exhibit = $input->{event} eq 'exhibit:touched';
                        if (!$allowed_exhibit || ($requires_exhibit && !defined $input->{exhibit})) {
                            api_error($client, 400, 'INVALID_LOG', 'Log fields are invalid');
                        } else {
                            my %record = (
                                event => $input->{event},
                                anger => int($input->{anger}),
                                elapsed_ms => int($input->{elapsed_ms}),
                            );
                            $record{exhibit} = $input->{exhibit} if defined $input->{exhibit};
                            my $line = $json->encode(\%record);
                            if (!open my $log, '>>:raw', "$root/api/data/log.jsonl") {
                                api_error($client, 500, 'LOG_WRITE_FAILED', 'Could not write play log');
                            } else {
                                my $write_ok = print {$log} $line, "\n";
                                my $close_ok = close $log;
                                if (!$write_ok || !$close_ok) {
                                    api_error($client, 500, 'LOG_WRITE_FAILED', 'Could not write play log');
                                } else {
                                    json_response($client, 200, { ok => JSON::PP::true });
                                }
                            }
                        }
                    }
                }
            }
        }
    } elsif ($path =~ m!\A/api(?:/|\z)!) {
        api_error($client, 404, 'NOT_FOUND', 'Unknown API route');
    } elsif ($method eq 'GET' && serve_static($client, $path)) {
    } else {
        api_error($client, 404, 'NOT_FOUND', 'Unknown API route');
    }

    close $client;
    exit 0;
}
