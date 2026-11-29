#!/usr/bin/env perl
# 01-io/01-read-a-file: Read a File
# Prompt: katas/01-io/01-read-a-file/kata.md
# Run: perl solution.pl

use v5.42;

use Carp qw(croak);

sub main {
    my $filename = 'input.txt';

    open my $fh, '<', $filename or croak "Could not open file '$filename': $!";

    # binmore not needed for unix systems, but added for Windows compatibility
    binmode $fh    or croak "Could not set binmode on file '$filename': $!";
    binmode STDOUT or croak "Could not set binmode on STDOUT: $!";
    while ( my $line = <$fh> ) {
        print $line or croak "Could not print line: $!";
    }
    close $fh or croak "Could not close file '$filename': $!";
    return 0;
}

main();
