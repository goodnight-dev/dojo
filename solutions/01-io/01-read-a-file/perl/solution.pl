#!/usr/bin/env perl
# 01-io/01-read-a-file: Read a File
# Prompt: katas/01-io/01-read-a-file/kata.md
# Run: perl solution.pl

use v5.42;

use Carp qw(croak);

sub main {
    my $filename = 'input.txt';

    open my $fh, '<', $filename or croak "Could not open file '$filename': $!";
    while ( my $line = <$fh> ) {
        print $line or croak "Could not read line from file '$filename': $!";
    }
    close $fh or croak "Could not close file '$filename': $!";
    return 0;
}

main();
