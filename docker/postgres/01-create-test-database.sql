-- Runs once, when the postgres volume is first created. The tests use this
-- database, and create it themselves if the volume predates this script.
CREATE DATABASE whitebank_test;
