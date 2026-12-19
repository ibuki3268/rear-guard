#!/usr/bin/perl
use strict;
use warnings;
use utf8;
use IO::Socket::INET;
use JSON::PP;
use FindBin qw($Bin);

my $root = $Bin;
$root =~ s/[\\\/]api$//;
my $port = $ENV{PORT} // 3000;

my $json = JSON::PP->new->utf8->canonical;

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
for my $line (@$lines) {
    die "Invalid line entry in api/data/lines.json\n"
        unless ref($line) eq 'HASH'
            && defined $line->{tag} && $line->{tag} ne ''
            && defined $line->{anger}
            && $line->{anger} =~ /\A\d+\z/
            && defined $line->{text} && $line->{text} ne '';
}

my $specimens = read_json_file("$root/api/data/specimen.json");
die "api/data/specimen.json must contain an array\n" unless ref($specimens) eq 'ARRAY';
die "api/data/specimen.json must not be empty\n" unless @$specimens;
for my $specimen (@$specimens) {
    die "Invalid specimen entry in api/data/specimen.json\n"
        unless ref($specimen) eq 'HASH'
            && defined $specimen->{name}
            && defined $specimen->{scientificName}
            && defined $specimen->{features}
            && defined $specimen->{diet}
            && defined $specimen->{danger}
            && $specimen->{danger} =~ /\A\d+\z/;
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
        405 => 'Method Not Allowed',
        413 => 'Payload Too Large',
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

print "rear-guard API listening on http://127.0.0.1:$port\n";

while (my $client = $server->accept) {
    $client->autoflush(1);
    my $packet = '';
    while ($packet !~ /\r\n\r\n/) {
        my $chunk = '';
        my $read = sysread($client, $chunk, 8192);
        last unless defined($read) && $read > 0;
        $packet .= $chunk;
    }
    my ($head, $body) = split /\r\n\r\n/, $packet, 2;
    $body //= '';
    my @request_lines = split /\r\n/, $head;
    my $request_line = shift @request_lines;
    next unless defined $request_line;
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
        } else {
            my $seed = exists $params{seed} && $params{seed} =~ /\A\d+\z/
                ? int($params{seed})
                : 12345;
            my $selected = $specimens->[$seed % scalar @$specimens];
            json_response($client, 200, $selected);
        }
    } elsif ($path eq '/api/v1/log') {
        if ($method ne 'POST') {
            api_error($client, 405, 'METHOD_NOT_ALLOWED', 'POST is required');
        } else {
            my $length = $headers{'content-length'} // 0;
            if ($length > 4096) {
                api_error($client, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
            } else {
                while (length($body) < $length) {
                    my $chunk = '';
                    my $read = sysread($client, $chunk, $length - length($body));
                    last unless defined($read) && $read > 0;
                    $body .= $chunk;
                }
                my $input = eval { $json->decode($body) };
                if ($@ || ref($input) ne 'HASH') {
                    api_error($client, 400, 'INVALID_JSON', 'Request body must be JSON');
                } elsif (!defined $input->{event}
                    || !defined $input->{anger}
                    || $input->{anger} !~ /\A\d+\z/
                    || !defined $input->{elapsed_ms}
                    || $input->{elapsed_ms} !~ /\A\d+\z/) {
                    api_error($client, 400, 'INVALID_LOG', 'event, anger, and elapsed_ms are required');
                } else {
                    my $allowed_event = $input->{event} =~ /\A[A-Za-z0-9:_-]{1,64}\z/;
                    my $allowed_exhibit = !defined $input->{exhibit}
                        || $input->{exhibit} =~ /\A[A-Za-z0-9_-]{1,32}\z/;
                    if (!$allowed_event || !$allowed_exhibit) {
                        api_error($client, 400, 'INVALID_LOG', 'Log fields are invalid');
                    } else {
                        my %record = (
                            event => $input->{event},
                            anger => int($input->{anger}),
                            elapsed_ms => int($input->{elapsed_ms}),
                        );
                        $record{exhibit} = $input->{exhibit} if defined $input->{exhibit};
                        my $line = $json->encode(\%record);
                        open my $log, '>>:raw', "$root/api/data/log.jsonl"
                            or api_error($client, 500, 'LOG_WRITE_FAILED', 'Could not write play log');
                        if (defined $log) {
                            print {$log} $line, "\n";
                            close $log;
                            json_response($client, 200, { ok => JSON::PP::true });
                        }
                    }
                }
            }
        }
    } elsif ($method eq 'GET' && serve_static($client, $path)) {
    } else {
        api_error($client, 404, 'NOT_FOUND', 'Unknown API route');
    }

    close $client;
}
