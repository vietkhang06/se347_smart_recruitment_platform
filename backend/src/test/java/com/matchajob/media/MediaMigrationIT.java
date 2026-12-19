package com.matchajob.media;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import java.sql.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

class MediaMigrationIT {
    @Test void upgradesV12CopyWithoutChangingExistingRowsOrMigrationChecksums() throws Exception {
        String url=System.getenv().getOrDefault("SPRING_TEST_DATASOURCE_URL","jdbc:postgresql://localhost:5433/matchajob_test");
        String user=System.getenv().getOrDefault("SPRING_TEST_DATASOURCE_USERNAME","matchajob_user");
        String password=System.getenv().getOrDefault("SPRING_TEST_DATASOURCE_PASSWORD","matchajob_password");
        String database="gk_upgrade_"+UUID.randomUUID().toString().replace("-","");
        int query=url.indexOf('?');
        String base=query<0?url:url.substring(0,query);
        String copyUrl=base.substring(0,base.lastIndexOf('/')+1)+database+(query<0?"":url.substring(query));
        try(var connection=DriverManager.getConnection(url,user,password);var statement=connection.createStatement()) {
            // V2 explicitly inspects public; a separate database prevents cross-schema trigger collisions.
            statement.execute("CREATE DATABASE "+database);
            try(var copy=DriverManager.getConnection(copyUrl,user,password);var copyStatement=copy.createStatement()) {
                Flyway.configure().dataSource(copyUrl,user,password).target("12").load().migrate();
                copyStatement.execute("INSERT INTO users(id,email,password_hash,full_name,role,status,is_verified) VALUES ('aabababa-0000-4000-8000-000000000001','legacy-gk@example.test','unchanged-hash','Legacy Sentinel','candidate','active',true)");
                Map<String,String> before=new TreeMap<>();
                List<String> tables=new ArrayList<>();
                try(var rows=copyStatement.executeQuery("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'flyway_schema_history' ORDER BY tablename")) {
                    while(rows.next())tables.add(rows.getString(1));
                }
                for(String table:tables)before.put(table,tableRows(copyStatement,table));
                String checksums=tableRows(copyStatement,"flyway_schema_history");
                var upgraded=Flyway.configure().dataSource(copyUrl,user,password).target("13").load();
                upgraded.migrate();upgraded.validate();
                for(String table:tables)assertThat(tableRows(copyStatement,table)).as(table).isEqualTo(before.get(table));
                try(var rows=copyStatement.executeQuery("SELECT coalesce(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),'') FROM (SELECT * FROM flyway_schema_history WHERE version::integer<=12) t")) {
                    rows.next();
                    assertThat(rows.getString(1)).isEqualTo(checksums);
                }
                assertThat(checksums).contains("V12__embedding_provenance.sql");
                assertThat(upgraded.info().current().getVersion().getVersion()).isEqualTo("13");
                try(var rows=copyStatement.executeQuery("SELECT count(*) FROM media_objects")) {rows.next();assertThat(rows.getInt(1)).isZero();}
                var current = Flyway.configure().dataSource(copyUrl,user,password).load();
                current.migrate();
                current.validate();
                try (var rows = copyStatement.executeQuery(
                        "SELECT to_regclass('public.media_assets'), to_regclass('public.billing_payments')")) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getString(1)).isEqualTo("media_assets");
                    assertThat(rows.getString(2)).isEqualTo("billing_payments");
                }
                for (String table : tables) {
                    try (var rows = copyStatement.executeQuery("SELECT count(*) FROM \"" + table + "\"")) {
                        rows.next();
                        assertThat(rows.getLong(1)).as(table).isGreaterThanOrEqualTo(before.get(table).lines().count());
                    }
                }
            } finally { statement.execute("DROP DATABASE "+database+" WITH (FORCE)"); }
        }
    }
    private String tableRows(Statement statement,String table) throws SQLException {
        try(var rows=statement.executeQuery("SELECT coalesce(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),'') FROM \""+table+"\" t")) {
            rows.next();return rows.getString(1);
        }
    }
}
